'use strict';
/*
 * TERL ワールドクリエイト
 * 本体 (../src/script.js) の .terl セーブ形式 version 2 を書き出すジェネレーター。
 * 本体の読み込み (loadGame) が要求する必須項目:
 *   width / height / grid / ownerGrid / nations(id必須)
 * それ以外は本体側でデフォルト補完されるが、0年地点の初期状態として
 * 意味のある値になるよう、ここでは一式を明示して書き出す。
 * grid: 0 海 / 1 陸 / 2 山脈 / 3 川 / 4 大河
 * climateGrid: 0 海洋 / 1 熱帯 / 2 乾燥帯 / 3 温帯 / 4 寒帯 / 5 極地 / 6 高山
 * elevationGrid: 0..1
 */

const POLITICAL_SYSTEMS = {
    ECONOMIC: ['自由放任主義', '社会的市場経済', '混合経済', '計画経済', '統制経済', '協同組合主義', '重商主義', '農本主義'],
    BROAD: ['民主主義', '権威主義', '全体主義'],
    DETAILED: {
        '民主主義': ['議院内閣制', '大統領制', '半大統領制', '二元代表制', '直接民主制'],
        '権威主義': ['絶対君主制', '立憲君主制', '軍事評議会制', '選挙君主制', '個人独裁制', '貴族寡頭制', '部族連合制', '一党優位制'],
        '全体主義': ['一党独裁制', '神権政治', '前衛党独裁', '軍事独裁制', '指導者崇拝体制']
    },
    STRUCTURE: ['単一国家', '連邦国家', '国家連合'],
    SOVEREIGN: {
        '民主主義': ['国民'],
        '権威主義': ['君主', '独裁者', '軍部', '貴族議会', '部族長会議', '党'],
        '全体主義': ['党', '宗教指導者', '独裁者']
    }
};
// 本体 REGIME_PROFILES の gov 値（統治力・正統性の初期値計算に使う）
const REGIME_GOV = {
    '議院内閣制': 62, '大統領制': 58, '半大統領制': 56, '二元代表制': 55, '直接民主制': 60,
    '絶対君主制': 48, '立憲君主制': 60, '軍事評議会制': 52, '選挙君主制': 50, '個人独裁制': 45,
    '貴族寡頭制': 50, '部族連合制': 42, '一党優位制': 55, '一党独裁制': 62, '神権政治': 55,
    '前衛党独裁': 66, '軍事独裁制': 54, '指導者崇拝体制': 50
};
const CLIMATE_NAMES = ['海洋', '熱帯', '乾燥帯', '温帯', '寒帯', '極地', '高山'];
const CLIMATE_COLORS = ['#173b59', '#24a148', '#d7a84b', '#75b85a', '#5e9bc2', '#e8f3f7', '#9b8f86'];
const TERRAIN_COLORS = ['#1a2a3a', '#3c4d3c', '#6b6b6b', '#2980b9', '#1f618d'];
const TERRAIN_NAMES = ['海', '陸地', '山脈', '川', '大河'];
const TECH_NAMES = ['原始的', '農耕社会', '工業化', '現代的', '未来的'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const int = (v, fallback) => Math.floor(num(v, fallback));

// 決定的な疑似乱数（プリセット生成を再現可能にする）
function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0; a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function makeNoise(rand) {
    const tableSize = 256;
    const r = new Array(tableSize);
    const perm = new Array(tableSize * 2);
    for (let i = 0; i < tableSize; i++) { r[i] = rand(); perm[i] = i; }
    for (let i = 0; i < tableSize; i++) {
        const j = Math.floor(rand() * tableSize);
        [perm[i], perm[j]] = [perm[j], perm[i]];
        perm[i + tableSize] = perm[i];
    }
    const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
    const lerp = (t, a, b) => a + t * (b - a);
    return function noise2D(x, y) {
        const xi = Math.floor(x) & 255, yi = Math.floor(y) & 255;
        const xf = x - Math.floor(x), yf = y - Math.floor(y);
        const u = fade(xf), v = fade(yf);
        const aa = r[perm[perm[xi] + yi]], ab = r[perm[perm[xi] + yi + 1]];
        const ba = r[perm[perm[xi + 1] + yi]], bb = r[perm[perm[xi + 1] + yi + 1]];
        return lerp(v, lerp(u, aa, ba), lerp(u, ab, bb));
    };
}
function fbm(noise, x, y, octaves) {
    let val = 0, amp = 0.5, freq = 1;
    for (let i = 0; i < octaves; i++) { val += noise(x * freq, y * freq) * amp; amp *= 0.5; freq *= 2; }
    return val;
}

// ---------- 状態 ----------
function blankState(size) {
    return {
        width: size, height: size,
        year: 0, scenario: 'BLITZKRIEG', worldTension: 0,
        isDemocracyAwakened: false, isSocialismSprouted: false,
        grid: new Array(size * size).fill(0),
        elevationGrid: new Array(size * size).fill(0),
        climateGrid: new Array(size * size).fill(0),
        ownerGrid: new Array(size * size).fill(-1),
        nations: [], alliances: [],
        nationIdCounter: 0, allianceIdCounter: 0,
        topExtra: {}
    };
}

let nationSeq = 0;
function newNation(partial) {
    const n = Object.assign({
        id: 0, baseName: '新国家', name: '', nameAuto: true,
        color: '#888888', leader: '-', religion: '太陽神教', cultureType: 'ALPHABET',
        sysBroad: '権威主義', sysDetailed: '絶対君主制', sovereign: '君主',
        stateStruct: '単一国家', ecoIdeology: '混合経済',
        pop: 3000, gdp: 500, industry: 30, tech: 0,
        stability: 85, governance: 55,
        soldiers: 300, soldierQuality: 1, equipQuality: 1, tanks: 0, ships: 0,
        aiDoctrine: 'BALANCED', masterId: -1, allianceId: -1,
        isIsolationist: false, isGrandEmpire: false,
        capitalTile: -1, cities: [], // cities: {name, tileIdx} 先頭が首都
        relations: {}, atWarWith: [],
        extra: {}
    }, partial || {});
    if (!n.name) n.name = formalName(n);
    return n;
}

// 本体 getNationSuffix と同じ規則で正式名を付ける（傀儡・大帝国・政体別）
function formalName(n, nationsById) {
    if (n.masterId !== -1 && nationsById && nationsById[n.masterId]) {
        return nationsById[n.masterId].name + '領' + n.baseName;
    }
    if (n.isGrandEmpire) return '大' + n.baseName + '帝国';
    let suffix = '国';
    const variant = Math.abs(n.id || 0);
    if (n.sysDetailed && (n.sysDetailed.includes('君主') || n.sovereign === '君主')) {
        suffix = variant % 7 === 0 ? '帝国' : ['王国', '王国', '王国', '大公国', '公国', '侯国'][variant % 6];
    } else if (n.sysDetailed && (n.sysDetailed.includes('軍事') || n.sovereign === '軍部')) {
        suffix = ['軍事政権', '軍政国', '軍部統治国'][variant % 3];
    } else if (n.sysDetailed && (n.sysDetailed.includes('神権') || n.sovereign === '宗教指導者')) {
        suffix = ['神聖国', '神権国', '聖座国', '神政国'][variant % 4];
    } else if (n.sysDetailed === '貴族寡頭制' || n.sovereign === '貴族議会') {
        suffix = '貴族共和国';
    } else if (n.sysDetailed === '部族連合制') {
        suffix = '部族連合';
    } else if (n.sysDetailed === '一党優位制') {
        suffix = '共和国';
    } else if (n.sysDetailed === '指導者崇拝体制') {
        suffix = '独裁国';
    } else if (n.sysBroad === '民主主義') {
        suffix = ['共和国', '共和国', '民主共和国', '自由共和国'][variant % 4];
        if (n.stateStruct === '連邦国家') suffix = variant % 3 === 0 ? '連邦' : '連邦共和国';
        if (n.stateStruct === '国家連合') suffix = variant % 2 === 0 ? '連合' : '国家連合';
        if (n.sysDetailed === '大統領制' && n.stateStruct === '連邦国家') suffix = '合衆国';
    } else if (n.sysBroad === '全体主義') {
        suffix = (n.ecoIdeology && (n.ecoIdeology.includes('計画') || n.ecoIdeology.includes('統制')))
            ? ['社会主義共和国', '人民共和国', '社会主義連邦', '人民民主共和国'][variant % 4]
            : ['独裁国', '専制国', '独裁政権'][variant % 3];
    } else if (n.sovereign === '独裁者') {
        suffix = '専制国';
    }
    return n.baseName + suffix;
}

// ---------- 地形生成（本体 generateTerrainFeatures / generateClimateMap 相当） ----------
function generateClimate(state, rand) {
    const { width, height, grid, elevationGrid } = state;
    const noise = makeNoise(rand);
    const seedX = rand() * 1000, seedY = rand() * 1000;
    state.climateGrid = new Array(width * height).fill(0);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (grid[idx] === 0) continue;
            const latitude = Math.abs((y / Math.max(1, height - 1)) * 2 - 1);
            const temperature = clamp(1 - latitude - (elevationGrid[idx] || 0) * 0.42, 0, 1);
            let coast = 0;
            for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
                const nx = x + dx, ny = y + dy;
                if (nx >= 0 && nx < width && ny >= 0 && ny < height && grid[ny * width + nx] === 0) {
                    coast = Math.max(coast, 1 - (Math.abs(dx) + Math.abs(dy)) / 5);
                }
            }
            const moisture = clamp(fbm(noise, x * 0.045 + seedX, y * 0.045 + seedY, 4) * 0.58
                + coast * 0.28 + (grid[idx] >= 3 ? 0.18 : 0), 0, 1);
            if (grid[idx] === 2 || (elevationGrid[idx] || 0) > 0.86) state.climateGrid[idx] = 6;
            else if (temperature < 0.16) state.climateGrid[idx] = 5;
            else if (temperature < 0.35) state.climateGrid[idx] = 4;
            else if (temperature > 0.68 && moisture < 0.30) state.climateGrid[idx] = 2;
            else if (temperature > 0.62) state.climateGrid[idx] = 1;
            else state.climateGrid[idx] = 3;
        }
    }
}

function generateTerrainFeatures(state, rand) {
    const { width, height, grid } = state;
    const noise = makeNoise(rand);
    // 海からの距離（2パス）
    const dist = new Array(width * height).fill(width * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (grid[idx] === 0) dist[idx] = 0;
        else {
            const left = x > 0 ? dist[idx - 1] : width * height;
            const top = y > 0 ? dist[idx - width] : width * height;
            dist[idx] = Math.min(dist[idx], Math.min(left, top) + 1);
        }
    }
    for (let y = height - 1; y >= 0; y--) for (let x = width - 1; x >= 0; x--) {
        const idx = y * width + x;
        if (grid[idx] !== 0) {
            const right = x < width - 1 ? dist[idx + 1] : width * height;
            const bottom = y < height - 1 ? dist[idx + width] : width * height;
            dist[idx] = Math.min(dist[idx], Math.min(right, bottom) + 1);
        }
    }
    let maxDist = 1;
    for (const d of dist) if (d > maxDist) maxDist = d;
    const seedX = rand() * 1000, seedY = rand() * 1000;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (grid[idx] === 0) { state.elevationGrid[idx] = 0; continue; }
        const base = Math.pow(dist[idx] / maxDist, 0.72);
        const broad = fbm(noise, x * 0.035 + seedX, y * 0.035 + seedY, 4);
        const detail = fbm(noise, x * 0.095 + seedX * 1.7, y * 0.095 + seedY * 1.7, 3);
        const ridgeNoise = noise(x * 0.022 + seedX * 0.3, y * 0.022 + seedY * 0.3);
        const ridge = 1 - Math.abs(ridgeNoise * 2 - 1);
        const regional = 0.78 + 0.22 * noise(x * 0.012 + seedX, y * 0.012 + seedY);
        state.elevationGrid[idx] = clamp((base * 0.34 + broad * 0.30 + detail * 0.16 + ridge * 0.20) * regional, 0, 1);
    }
    // 既存の山・川はいったん陸に戻してから付け直す
    const land = [];
    for (let i = 0; i < width * height; i++) {
        if (grid[i] !== 0) { grid[i] = 1; land.push(i); }
    }
    const byElev = [...land].sort((a, b) => state.elevationGrid[b] - state.elevationGrid[a]);
    const mountainCount = Math.floor(land.length * 0.08);
    for (let i = 0; i < mountainCount; i++) grid[byElev[i]] = 2;
    // 河川（水理侵食の簡易シミュレーション、本体と同じ閾値）
    const flow = new Array(width * height).fill(0);
    const drops = Math.floor(land.length * 2.0);
    for (let i = 0; i < drops && land.length; i++) {
        let curr = byElev[Math.floor(rand() * (byElev.length / 2))];
        for (let step = 0; step < 200; step++) {
            flow[curr]++;
            const cx = curr % width, cy = Math.floor(curr / width);
            let lowest = -1, minH = state.elevationGrid[curr];
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                const nx = cx + dx, ny = cy + dy;
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
                const nIdx = ny * width + nx;
                const h = grid[nIdx] === 0 ? -1 : state.elevationGrid[nIdx];
                if (h < minH) { minH = h; lowest = nIdx; }
            }
            if (lowest === -1 || grid[lowest] === 0) break;
            curr = lowest;
        }
    }
    for (let i = 0; i < width * height; i++) {
        if (grid[i] === 0 || grid[i] === 2) continue;
        if (flow[i] > Math.max(90, land.length * 0.004)) grid[i] = 4;
        else if (flow[i] > Math.max(12, land.length * 0.0008)) grid[i] = 3;
    }
    generateClimate(state, rand);
}

function randomContinent(state, seaLevel, rand) {
    const { width, height } = state;
    const noise = makeNoise(rand);
    const seedX = rand() * 1000, seedY = rand() * 1000;
    const scale = 5.5 / width;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        // 端を海にして大陸が画面外へ切れないようにする
        const edge = Math.min(x, y, width - 1 - x, height - 1 - y) / (width * 0.09);
        const falloff = clamp(edge, 0, 1) * 0.12;
        const v = fbm(noise, x * scale * 4 + seedX, y * scale * 4 + seedY, 5) + falloff;
        state.grid[idx] = v > seaLevel ? 1 : 0;
        state.ownerGrid[idx] = -1;
    }
    state.nations = [];
    state.alliances = [];
    state.nationIdCounter = 0;
    state.allianceIdCounter = 0;
    generateTerrainFeatures(state, rand);
}

// ---------- 領土・都市・数値の自動設定 ----------
// 首都タイルから地形コスト付きで全陸地を分割する（本体 MEGA_NATIONS の方式）
function divideTerritory(state) {
    const { width, height, grid } = state;
    const seeds = state.nations.filter(n => n.capitalTile >= 0 && grid[n.capitalTile] !== 0);
    if (!seeds.length) return 0;
    const dist = new Array(width * height).fill(Infinity);
    const owner = new Array(width * height).fill(-1);
    // 簡易バケット Dijkstra（コストは整数 1..4）
    const maxD = 4 * width * height;
    const buckets = new Map();
    let queued = 0;
    const push = (idx, d, id) => {
        if (d >= dist[idx]) return;
        dist[idx] = d; owner[idx] = id;
        if (!buckets.has(d)) buckets.set(d, []);
        buckets.get(d).push(idx); queued++;
    };
    seeds.forEach(n => push(n.capitalTile, 0, n.id));
    let current = 0;
    while (queued > 0) {
        while (!buckets.has(current) || buckets.get(current).length === 0) {
            current++;
            if (current > maxD) break;
        }
        if (current > maxD) break;
        const idx = buckets.get(current).pop();
        queued--;
        if (current > dist[idx]) continue;
        const cx = idx % width, cy = Math.floor(idx / width);
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const nIdx = ny * width + nx;
            if (grid[nIdx] === 0) continue;
            const cost = grid[nIdx] === 2 ? 4 : grid[nIdx] === 4 ? 3 : grid[nIdx] === 3 ? 2 : 1;
            push(nIdx, current + cost, owner[idx]);
        }
    }
    state.ownerGrid = owner;
    return seeds.length;
}

function tilesOf(state, nationId) {
    const tiles = [];
    for (let i = 0; i < state.ownerGrid.length; i++) {
        if (state.ownerGrid[i] === nationId && state.grid[i] !== 0) tiles.push(i);
    }
    return tiles;
}

// 本体の人口容量 tiles*1000*(1+tech*0.5) の中で増減が暴れない目安にそろえる
function autoStats(state, n, rand) {
    const tiles = tilesOf(state, n.id).length;
    const density = 120 + rand() * 380; // 1タイルあたり人口の目安
    n.pop = Math.max(500, Math.floor(tiles * density));
    const dev = 0.05 + n.tech * 0.035 + rand() * 0.03; // GDP/人口
    n.gdp = Math.max(50, Math.floor(n.pop * dev));
    n.industry = Math.floor(clamp(12 + n.tech * 22 + tiles * 0.12 + rand() * 12, 5, 220));
    n.soldiers = Math.floor(n.pop * (0.02 + rand() * 0.03));
    n.soldierQuality = Math.round((0.7 + rand() * 0.6) * 100) / 100;
    n.equipQuality = Math.round((0.7 + rand() * 0.6) * 100) / 100;
    n.tanks = n.tech >= 2 ? Math.floor(tiles * 0.15 * rand()) : 0;
    n.ships = n.tech >= 2 ? Math.floor(tiles * 0.08 * rand()) : 0;
    n.stability = Math.floor(70 + rand() * 30);
    n.governance = Math.floor(clamp((REGIME_GOV[n.sysDetailed] || 50) + n.tech * 5 + rand() * 10, 5, 100));
}

const CITY_SUFFIX = ['市', '府', '京', '港', '都', '城', '宿', '町'];
function autoCities(state, n, rand) {
    const tiles = tilesOf(state, n.id);
    if (!tiles.length) return;
    const capital = n.capitalTile >= 0 && state.ownerGrid[n.capitalTile] === n.id
        ? n.capitalTile : tiles[0];
    const cities = [{ name: n.baseName + '府', tileIdx: capital }];
    const target = clamp(Math.floor(tiles.length / 45), 1, 40);
    const minDistSq = Math.max(16, Math.floor(state.width * state.width / 900));
    let guard = 0;
    while (cities.length < target && guard++ < target * 60) {
        const t = tiles[Math.floor(rand() * tiles.length)];
        const tx = t % state.width, ty = Math.floor(t / state.width);
        const tooClose = cities.some(c => {
            const dx = (c.tileIdx % state.width) - tx;
            const dy = Math.floor(c.tileIdx / state.width) - ty;
            return dx * dx + dy * dy < minDistSq;
        });
        if (tooClose) continue;
        cities.push({ name: n.baseName + CITY_SUFFIX[Math.floor(rand() * CITY_SUFFIX.length)] + (cities.length > 1 ? cities.length : ''), tileIdx: t });
    }
    n.cities = cities;
    n.capitalTile = capital;
}

// ---------- .terl 書き出し ----------
function centroidOf(state, tiles) {
    if (!tiles.length) return { centroid: { x: 0, y: 0 }, visualCentroid: { x: 0, y: 0 }, largest: 0 };
    const { width, height } = state;
    let sx = 0, sy = 0;
    const set = new Set(tiles);
    tiles.forEach(t => { sx += t % width; sy += Math.floor(t / width); });
    // 最大連結成分（本体のラベル位置用）
    const seen = new Set();
    let best = [];
    for (const start of tiles) {
        if (seen.has(start)) continue;
        const comp = [];
        const stack = [start];
        seen.add(start);
        while (stack.length) {
            const cur = stack.pop();
            comp.push(cur);
            const cx = cur % width, cy = Math.floor(cur / width);
            for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
                const nIdx = ny * width + nx;
                if (set.has(nIdx) && !seen.has(nIdx)) { seen.add(nIdx); stack.push(nIdx); }
            }
        }
        if (comp.length > best.length) best = comp;
    }
    let bx = 0, by = 0;
    best.forEach(t => { bx += t % width; by += Math.floor(t / width); });
    return {
        centroid: { x: sx / tiles.length, y: sy / tiles.length },
        visualCentroid: best.length ? { x: bx / best.length, y: by / best.length } : { x: 0, y: 0 },
        largest: best.length
    };
}

function defaultFactions(n) {
    if (n.sysBroad === '民主主義') return { reform: 35, conservative: 30, military: 10, populace: 25 };
    if (n.sysBroad === '全体主義') return { reform: 8, conservative: 37, military: 30, populace: 25 };
    if ((n.sysDetailed || '').includes('軍事')) return { reform: 10, conservative: 25, military: 45, populace: 20 };
    if ((n.sysDetailed || '').includes('君主')) return { reform: 15, conservative: 45, military: 20, populace: 20 };
    return { reform: 18, conservative: 34, military: 23, populace: 25 };
}

function defaultParties(n) {
    if (n.sysBroad !== '民主主義') return [];
    const names = n.cultureType === 'KANJI'
        ? ['自由党', '民主党', '社会党', '保守党']
        : ['Liberal Party', 'Democrats', 'Socialists', 'Conservatives'];
    const colors = ['#3498db', '#e74c3c', '#f1c40f', '#2ecc71'];
    const supports = [38, 32, 18, 12];
    return names.map((name, i) => ({
        name, color: colors[i], support: supports[i], seats: supports[i], ideology: 'Generic'
    }));
}

function buildTerl(state) {
    const { width, height } = state;
    const nationsById = {};
    state.nations.forEach(n => { nationsById[n.id] = n; });
    // 海の上の所有権は消す
    const ownerGrid = state.ownerGrid.map((o, i) => (state.grid[i] === 0 ? -1 : o));
    const alliances = state.alliances.map(a => {
        const members = state.nations.filter(n => n.allianceId === a.id).map(n => n.id);
        return {
            id: a.id, name: a.name,
            leaderId: members.includes(a.leaderId) ? a.leaderId : (members[0] ?? -1),
            members, color: a.color,
            history: [{ year: state.year, event: `同盟「${a.name}」が結成されました。` }],
            visualCentroid: { x: 0, y: 0 }, visualAngle: 0,
            largestComponentSize: 0, visualLabelSpan: 0,
            labelUseFormal: null, customName: true
        };
    }).filter(a => a.members.length > 0);

    const nations = state.nations.map(n => {
        const tiles = [];
        for (let i = 0; i < ownerGrid.length; i++) if (ownerGrid[i] === n.id) tiles.push(i);
        const tileSet = new Set(tiles);
        let cities = (n.cities || []).filter(c => tileSet.has(c.tileIdx))
            .map(c => ({ name: c.name, tileIdx: c.tileIdx, nationId: n.id, unrest: 0, partySupport: {} }));
        if (!cities.length && tiles.length) {
            const cap = tileSet.has(n.capitalTile) ? n.capitalTile : tiles[0];
            cities = [{ name: n.baseName + '府', tileIdx: cap, nationId: n.id, unrest: 0, partySupport: {} }];
        }
        const { centroid, visualCentroid, largest } = centroidOf(state, tiles);
        const gov = REGIME_GOV[n.sysDetailed] || 50;
        const allies = state.nations
            .filter(o => o.id !== n.id && n.allianceId !== -1 && o.allianceId === n.allianceId)
            .map(o => o.id);
        const name = n.nameAuto ? formalName(n, nationsById) : (n.name || formalName(n, nationsById));
        const base = {
            id: n.id, color: n.color, cultureType: n.cultureType,
            baseName: n.baseName, name, regimeNumber: 1,
            religion: n.religion, leader: n.leader,
            pop: Math.max(0, Math.floor(n.pop)), gdp: Math.max(0, Math.floor(n.gdp)),
            industry: Math.max(0, n.industry), tech: clamp(int(n.tech, 0), 0, 4),
            sysBroad: n.sysBroad, sysDetailed: n.sysDetailed, govType: n.sysDetailed,
            sovereign: n.sovereign, stateStruct: n.stateStruct, ecoIdeology: n.ecoIdeology,
            isIsolationist: !!n.isIsolationist, isolationismManual: !!n.isIsolationist,
            isGrandEmpire: !!n.isGrandEmpire,
            stability: clamp(n.stability, 0, 100),
            legitimacy: clamp(45 + gov * 0.4, 0, 100),
            regimeSupport: clamp(40 + gov * 0.3, 0, 100),
            regimeSince: state.year, leaderSince: state.year, dynastyGeneration: 1,
            leaderParty: '', leaderTrait: null, leaderParanoia: false,
            factions: defaultFactions(n),
            personality: { expansion: 0, commerce: 0, military: 0, reform: 0, risk: 0 },
            budgetAllocation: { industry: 0.3, military: 0.25, welfare: 0.25, research: 0.2 },
            budgetReviewYear: state.year, researchPoints: 0,
            puppetAutonomy: 30, puppetDiscontent: 25,
            governance: clamp(n.governance, 0, 100), unrest: 0,
            soldiers: Math.max(0, Math.floor(n.soldiers)),
            soldierQuality: n.soldierQuality, equipQuality: n.equipQuality,
            tanks: Math.max(0, Math.floor(n.tanks)), ships: Math.max(0, Math.floor(n.ships)),
            relations: Object.assign({}, n.relations),
            atWarWith: [...(n.atWarWith || [])],
            warStartedAt: {}, defensiveWins: {}, warContribution: {},
            isolationWarTargets: {}, truces: {}, puppetDemandAt: {},
            warGoalPuppet: {}, warStartTiles: {},
            megaCoreTiles: 0, megaHomelandTiles: [], lastEnclaveSaleYear: -1,
            centroid, visualCentroid, visualAngle: 0, largestComponentSize: largest,
            isDead: tiles.length === 0, isRebel: false, parentName: '',
            rebellionCooldown: 0,
            isPuppet: n.masterId !== -1 && !!nationsById[n.masterId],
            masterId: n.masterId, puppetSince: n.masterId !== -1 ? state.year : 0,
            allies, allianceId: alliances.some(a => a.id === n.allianceId) ? n.allianceId : -1,
            organizationIds: [], aiDoctrine: n.aiDoctrine,
            aiLastActionYear: 0, aiWarWeariness: 0,
            cities, tiles,
            supportHistory: [], partySystem: 'MULTI_PARTY',
            parties: defaultParties(n), president: null,
            parliamentSize: 100, electionYear: 0, midtermYear: 0,
            isDividedGovernment: false,
            lastGdp: Math.max(0, Math.floor(n.gdp)), lastHistoryYear: state.year
            // policyTree は省略する。本体が読み込み時に生成する。
        };
        // 編集元ファイルにあった未知フィールドは残す（ただし上書きはしない）
        for (const [k, v] of Object.entries(n.extra || {})) {
            if (!(k in base)) base[k] = v;
        }
        return base;
    });

    // 国名の継承用メモリ（首都・都市の土地に基本名を記録する）
    const cell = Math.max(2, Math.round(width / 32));
    const regionNameMemory = {};
    const cityNameMemory = {};
    nations.forEach(n => {
        n.cities.forEach((c, idx) => {
            const x = c.tileIdx % width, y = Math.floor(c.tileIdx / width);
            const key = Math.floor(x / cell) + ',' + Math.floor(y / cell);
            const entry = {
                baseName: n.baseName, cultureType: n.cultureType, year: state.year,
                x, y, nationId: n.id, continent: -1,
                climate: state.climateGrid[c.tileIdx] || 3
            };
            const existing = regionNameMemory[key] || [];
            regionNameMemory[key] = [entry, ...existing.filter(e => e.nationId !== n.id)].slice(0, 4);
            cityNameMemory[c.tileIdx] = {
                baseName: n.baseName, cultureType: n.cultureType, year: state.year,
                x, y, nationId: n.id, cityName: c.name, isCapital: idx === 0
            };
        });
    });

    const data = Object.assign({}, state.topExtra || {}, {
        version: 2,
        width, height,
        currentScenario: state.scenario, activeScenario: state.scenario,
        grid: [...state.grid],
        elevationGrid: state.elevationGrid.map(v => Math.round(clamp(v, 0, 1) * 1000) / 1000),
        climateGrid: [...state.climateGrid],
        militaryGrid: new Array(width * height).fill(0),
        ownerGrid,
        nations,
        nationIdCounter: Math.max(state.nationIdCounter, ...nations.map(n => n.id + 1), 0),
        alliances,
        allianceIdCounter: Math.max(state.allianceIdCounter, ...alliances.map(a => a.id + 1), 0),
        organizations: [], orgIdCounter: 0,
        year: state.year, worldTension: clamp(state.worldTension, 0, 100),
        hasExperiencedHighWorldTension: state.worldTension >= 70,
        isUnitedNationsEstablished: false,
        hegemonId: -1, hegemonStatus: '', highTensionDuration: 0,
        isDemocracyAwakened: !!state.isDemocracyAwakened,
        isSocialismSprouted: !!state.isSocialismSprouted,
        isDemocracyDefeated: false, isSocialismDefeated: false,
        hasHadDemocracy: !!state.isDemocracyAwakened,
        hasHadSocialism: !!state.isSocialismSprouted,
        isWorldUnified: false,
        internationalAllianceId: -1, internationalVersion: 1, hasShownInternationalModal: false,
        alliedNationsId: -1, hasShownAlliedNationsModal: false,
        isSpecialAlliancesEnabled: false, isEventModalEnabled: false,
        isIslandDefenseEnabled: true, isIsolationismEnabled: true,
        isFixedProperNamesEnabled: false, fixedProperNamePool: [], fixedProperNamePlaces: [],
        isLabelCameraFollowEnabled: false,
        regionNameMemory, cityNameMemory,
        nameInheritanceLevel: 85,
        mapRotationDeg: 0, frameCounter: 0, simSpeed: 10,
        concertDuration: 0, concertMembers: [],
        partitionPacts: [], pactIdCounter: 0,
        worldSeed: null,
        worldStats: {
            version: 1, governanceStage: 0, seed: null, startedYear: state.year,
            records: [], currentOver50Streak: 0, maxOver50Streak: 0,
            hasExceeded50: false, reMultipolarYear: null,
            maxNationRatioEver: 0, maxNationRatioYear: null
        }
    });
    return data;
}

function validateState(state) {
    const errors = [], warnings = [];
    const land = state.grid.filter(g => g !== 0).length;
    if (!land) errors.push('陸地がありません。');
    if (!state.nations.length) errors.push('国がありません。');
    const names = new Map();
    state.nations.forEach(n => {
        const tiles = tilesOf(state, n.id).length;
        if (!tiles) warnings.push(`「${n.baseName}」に領土がありません（滅亡状態で書き出されます）。`);
        if (tiles && (n.capitalTile < 0 || state.ownerGrid[n.capitalTile] !== n.id)) {
            warnings.push(`「${n.baseName}」の首都が自国領にありません（書き出し時に領土内の都市へ寄せます）。`);
        }
        if (names.has(n.baseName)) warnings.push(`基本名「${n.baseName}」が重複しています。`);
        names.set(n.baseName, n.id);
        if (n.pop <= 0) warnings.push(`「${n.baseName}」の人口が0です。`);
    });
    let unowned = 0;
    for (let i = 0; i < state.grid.length; i++) {
        if (state.grid[i] !== 0 && state.ownerGrid[i] === -1) unowned++;
    }
    if (unowned) warnings.push(`無主地の陸地が ${unowned} タイルあります（そのまま開始もできます）。`);
    return { errors, warnings, land, unowned };
}

// 既存 .terl の読み込み（編集用）
function stateFromTerl(data) {
    if (!data || typeof data !== 'object' || !Number.isInteger(data.width)
        || !Array.isArray(data.grid) || !Array.isArray(data.ownerGrid)
        || data.grid.length !== data.width * data.height) {
        throw new Error('.terl の形式が正しくありません');
    }
    const state = blankState(data.width);
    state.height = data.height;
    state.year = num(data.year, 0);
    state.scenario = data.activeScenario || data.currentScenario || 'BLITZKRIEG';
    state.worldTension = num(data.worldTension, 0);
    state.isDemocracyAwakened = !!data.isDemocracyAwakened;
    state.isSocialismSprouted = !!data.isSocialismSprouted;
    state.grid = data.grid.map(v => clamp(int(v, 0), 0, 4));
    state.ownerGrid = data.ownerGrid.map(v => (Number.isInteger(v) ? v : -1));
    if (Array.isArray(data.elevationGrid) && data.elevationGrid.length === state.grid.length) {
        state.elevationGrid = data.elevationGrid.map(v => clamp(num(v, 0), 0, 1));
    }
    if (Array.isArray(data.climateGrid) && data.climateGrid.length === state.grid.length) {
        state.climateGrid = data.climateGrid.map(v => clamp(int(v, 0), 0, 6));
    }
    const known = new Set(['id', 'baseName', 'name', 'color', 'leader', 'religion', 'cultureType',
        'sysBroad', 'sysDetailed', 'sovereign', 'stateStruct', 'ecoIdeology', 'pop', 'gdp',
        'industry', 'tech', 'stability', 'governance', 'soldiers', 'soldierQuality',
        'equipQuality', 'tanks', 'ships', 'aiDoctrine', 'masterId', 'allianceId',
        'isIsolationist', 'isGrandEmpire', 'cities', 'relations', 'atWarWith', 'tiles']);
    state.nations = (data.nations || []).filter(n => n && Number.isInteger(n.id)).map(n => {
        const extra = {};
        Object.entries(n).forEach(([k, v]) => { if (!known.has(k)) extra[k] = v; });
        const cities = (n.cities || []).filter(c => c && Number.isInteger(c.tileIdx))
            .map(c => ({ name: c.name || '都市', tileIdx: c.tileIdx }));
        return newNation({
            id: n.id, baseName: n.baseName || n.name || '不明', name: n.name || '',
            nameAuto: false, color: /^#[0-9a-fA-F]{6}$/.test(n.color || '') ? n.color : '#888888',
            leader: n.leader || '-', religion: n.religion || '-',
            cultureType: n.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
            sysBroad: n.sysBroad || '権威主義', sysDetailed: n.sysDetailed || n.govType || '絶対君主制',
            sovereign: n.sovereign || '君主', stateStruct: n.stateStruct || '単一国家',
            ecoIdeology: n.ecoIdeology || '混合経済',
            pop: num(n.pop, 1000), gdp: num(n.gdp, 100), industry: num(n.industry, 10),
            tech: clamp(int(n.tech, 0), 0, 4), stability: num(n.stability, 85),
            governance: num(n.governance, 55), soldiers: num(n.soldiers, 0),
            soldierQuality: num(n.soldierQuality, 1), equipQuality: num(n.equipQuality, 1),
            tanks: num(n.tanks, 0), ships: num(n.ships, 0),
            aiDoctrine: n.aiDoctrine || 'BALANCED',
            masterId: Number.isInteger(n.masterId) ? n.masterId : -1,
            allianceId: Number.isInteger(n.allianceId) ? n.allianceId : -1,
            isIsolationist: !!n.isIsolationist, isGrandEmpire: !!n.isGrandEmpire,
            capitalTile: cities.length ? cities[0].tileIdx : -1,
            cities, relations: n.relations || {}, atWarWith: n.atWarWith || [],
            extra
        });
    });
    state.alliances = (data.alliances || []).filter(a => a && Number.isInteger(a.id)).map(a => ({
        id: a.id, name: a.name || '同盟',
        color: /^#[0-9a-fA-F]{6}$/.test(a.color || '') ? a.color : '#888888',
        leaderId: Number.isInteger(a.leaderId) ? a.leaderId : -1
    }));
    state.nationIdCounter = Math.max(num(data.nationIdCounter, 0),
        ...state.nations.map(n => n.id + 1), 0);
    state.allianceIdCounter = Math.max(num(data.allianceIdCounter, 0),
        ...state.alliances.map(a => a.id + 1), 0);
    return state;
}

// ---------- WW1前夜（1914年）プリセット ----------
// 経度 -180..180 / 緯度 78..-58 を 256x256 に投影し、
// 大陸と1914年の国境を粗い多角形で再現する。
// 人口・兵士はゲーム内スケールに合わせて実数の約1/1000。
const WW1_LAND = [
    // 北米
    '-168,66 -158,71 -141,70 -125,70 -115,68 -100,69 -92,66 -85,66 -82,62 -79,58 -77,55 -65,50 -56,47 -60,45 -66,44 -70,42 -72,40 -74,39 -76,35 -79,33 -81,31 -81,25 -83,28 -85,30 -89,30 -94,29 -97,26 -97,23 -94,19 -91,19 -90,21 -87,21 -88,17 -86,13 -83,9 -79,9 -77,7 -80,8 -84,12 -88,14 -92,15 -96,16 -101,18 -105,20 -108,23 -110,24 -114,29 -117,33 -121,35 -124,40 -124,46 -128,51 -133,56 -140,60 -150,60 -158,58 -162,61 -166,60 -168,66',
    '-110,69 -95,69 -85,67 -80,70 -88,72 -105,72 -110,69',
    // 南米
    '-77,7 -75,10 -72,12 -68,11 -62,10 -55,6 -50,0 -44,-3 -35,-8 -37,-12 -39,-16 -40,-22 -46,-24 -49,-29 -53,-34 -57,-38 -62,-39 -65,-41 -65,-45 -67,-49 -68,-52 -68,-55 -71,-55 -74,-52 -74,-47 -73,-42 -73,-37 -72,-32 -71,-27 -70,-20 -70,-18 -75,-15 -77,-12 -79,-8 -81,-5 -80,-1 -77,3 -77,7',
    // アフリカ
    '-17,15 -16,20 -13,28 -9,31 -6,35 -2,35 3,37 10,37 11,34 20,32 25,32 32,31 34,28 36,24 38,21 40,16 43,12 48,11 51,12 51,10 48,6 44,0 41,-4 40,-10 39,-16 36,-20 35,-24 33,-27 30,-31 26,-34 20,-35 18,-33 16,-29 14,-23 12,-18 13,-12 12,-6 9,-1 9,4 4,6 -2,5 -8,4 -13,8 -16,12 -17,15',
    // ユーラシア
    '-9,37 -9,43 -2,44 -1,46 -5,48 -2,50 2,51 5,53 8,54 8,57 5,58 5,61 8,63 12,66 16,68 22,70 31,70 40,67 50,69 60,69 70,72 80,73 90,75 100,77 110,74 120,73 130,72 140,72 150,70 160,70 170,67 178,66 178,64 170,60 162,61 160,56 156,51 150,59 143,52 142,47 141,42 135,44 132,43 130,42 128,40 126,38 122,38 120,35 122,31 121,28 117,24 112,22 108,19 109,14 107,9 104,8 101,6 99,8 98,13 95,16 92,21 89,22 86,20 80,15 77,8 75,12 72,19 68,23 66,25 61,25 57,27 52,28 49,30 50,26 54,24 58,23 59,22 55,17 50,15 45,13 43,12 41,16 39,21 36,28 34,31 36,34 36,36 31,36 28,37 26,38 23,36 22,37 20,40 18,40 16,38 16,40 14,42 12,44 10,44 7,44 3,43 0,39 -2,37 -6,36 -9,37',
    // 島々
    '-45,60 -42,65 -40,70 -32,76 -22,76 -20,72 -26,68 -33,64 -40,61 -45,60', // グリーンランド
    '-5,50 -2,51 1,51 1,53 0,55 -2,57 -4,58 -6,57 -5,54 -3,53 -5,50', // グレートブリテン島
    '-10,52 -6,52 -6,54 -7,55 -10,55 -10,53 -10,52', // アイルランド
    '-22,64 -15,64 -14,65 -15,66 -21,66 -23,65 -22,64', // アイスランド
    '130,31 132,33 135,34 138,35 140,36 141,39 141,42 139,40 138,37 135,35 131,33 129,32 130,31', // 本州・九州
    '140,42 143,42 145,44 143,45 140,44 140,42', // 北海道
    '142,46 143,50 143,54 142,54 141,49 142,46', // サハリン
    '120,25 122,25 121,22 120,23 120,25', // 台湾
    '95,5 99,2 103,-2 106,-6 104,-5 100,-1 96,3 95,5', // スマトラ
    '105,-6 110,-7 114,-7 114,-9 108,-8 105,-7 105,-6', // ジャワ
    '109,0 110,3 113,5 117,7 119,2 118,-2 114,-3 110,-3 109,0', // ボルネオ
    '119,0 121,1 123,0 121,-2 120,-5 119,-3 119,0', // スラウェシ
    '131,-1 136,-2 141,-3 146,-6 150,-9 147,-9 143,-8 138,-6 133,-4 131,-3 131,-1', // ニューギニア
    '120,18 122,18 122,15 121,13 124,11 126,9 126,7 123,7 122,9 120,12 119,15 120,18', // フィリピン
    '44,-13 49,-14 50,-18 48,-23 46,-25 44,-24 43,-19 44,-13', // マダガスカル
    '80,10 82,9 81,6 80,7 80,10', // セイロン
    '113,-22 114,-27 115,-33 118,-35 124,-33 130,-32 135,-35 138,-36 140,-38 145,-38 148,-38 151,-34 153,-29 153,-25 151,-21 147,-19 144,-15 142,-11 141,-13 142,-17 139,-18 136,-15 136,-12 132,-11 129,-14 126,-14 122,-17 118,-20 114,-21 113,-22', // オーストラリア
    '167,-46 170,-44 173,-42 174,-40 176,-38 178,-37 176,-37 174,-38 173,-40 171,-42 169,-45 167,-46', // ニュージーランド
    '-85,23 -80,23 -76,21 -74,20 -77,21 -82,22 -85,22 -85,23', // キューバ
    '-74,20 -69,19 -68,18 -71,18 -74,18 -74,20' // イスパニョーラ
];
// [基本名, 正式名, 色, 首都[lon,lat], 指導者, 宗教, 大枠, 詳細, 主権者, 構造, 経済,
//  人口(百万,植民地含む), GDP/人口, 産業, 技術, 兵士(千), 艦船, 方針, 宗主国基本名]
const WW1_NATIONS = [
    ['ドイツ', 'ドイツ帝国', '#3a3a3a', [13.4, 52.5], 'ヴィルヘルム2世', '太陽神教', '権威主義', '立憲君主制', '君主', '連邦国家', '混合経済', 77, 0.17, 140, 2, 800, 60, 'AGGRESSIVE', null],
    ['オーストリア', 'オーストリア＝ハンガリー帝国', '#b8860b', [16.4, 48.2], 'フランツ・ヨーゼフ1世', '太陽神教', '権威主義', '立憲君主制', '君主', '国家連合', '混合経済', 52, 0.11, 95, 2, 450, 15, 'BALANCED', null],
    ['フランス', 'フランス共和国', '#2a4d9b', [2.35, 48.85], 'ポアンカレ', '太陽神教', '民主主義', '議院内閣制', '国民', '単一国家', '混合経済', 90, 0.14, 115, 2, 800, 45, 'DIPLOMATIC', null],
    ['イギリス', 'グレートブリテン及びアイルランド連合王国', '#8b1a1a', [-0.13, 51.5], 'ジョージ5世', '太陽神教', '民主主義', '議院内閣制', '国民', '単一国家', '自由放任主義', 440, 0.10, 150, 2, 700, 110, 'DIPLOMATIC', null],
    ['ロシア', 'ロシア帝国', '#2e6b30', [30.3, 59.9], 'ニコライ2世', '太陽神教', '権威主義', '絶対君主制', '君主', '単一国家', '混合経済', 175, 0.07, 80, 2, 1400, 30, 'AGGRESSIVE', null],
    ['イタリア', 'イタリア王国', '#1f7a4d', [12.5, 41.9], 'ヴィットーリオ・エマヌエーレ3世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 40, 0.10, 80, 2, 300, 25, 'BALANCED', null],
    ['オスマン', 'オスマン帝国', '#7a1f1f', [28.97, 41.0], 'メフメト5世', '海霊信仰', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 21, 0.06, 35, 1, 300, 10, 'BALANCED', null],
    ['アメリカ', 'アメリカ合衆国', '#3b6ea5', [-77.0, 38.9], 'ウィルソン', '太陽神教', '民主主義', '大統領制', '国民', '連邦国家', '自由放任主義', 109, 0.22, 160, 2, 100, 55, 'DIPLOMATIC', null],
    ['日本', '大日本帝国', '#c0392b', [139.7, 35.7], '大正天皇', '自然の秩序', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 77, 0.08, 85, 2, 250, 40, 'AGGRESSIVE', null],
    ['中国', '中華民国', '#d4a017', [116.4, 39.9], '袁世凱', '自然の秩序', '権威主義', '個人独裁制', '独裁者', '単一国家', '農本主義', 430, 0.035, 40, 1, 500, 8, 'BALANCED', null],
    ['スペイン', 'スペイン王国', '#c60b1e', [-3.7, 40.4], 'アルフォンソ13世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 21, 0.08, 50, 2, 150, 12, 'BALANCED', null],
    ['ポルトガル', 'ポルトガル共和国', '#046a38', [-9.1, 38.7], 'アルリアガ', '太陽神教', '民主主義', '議院内閣制', '国民', '単一国家', '混合経済', 14, 0.06, 35, 1, 60, 6, 'DIPLOMATIC', null],
    ['ベルギー', 'ベルギー王国', '#000000', [4.35, 50.85], 'アルベール1世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 22, 0.10, 90, 2, 60, 2, 'DIPLOMATIC', null],
    ['オランダ', 'オランダ王国', '#e67e22', [4.9, 52.37], 'ウィルヘルミナ', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '自由放任主義', 44, 0.10, 80, 2, 50, 15, 'DIPLOMATIC', null],
    ['スイス', 'スイス連邦', '#da291c', [7.45, 46.95], '-', '太陽神教', '民主主義', '直接民主制', '国民', '連邦国家', '社会的市場経済', 3.9, 0.16, 85, 2, 30, 0, 'DIPLOMATIC', null],
    ['デンマーク', 'デンマーク王国', '#c8102e', [12.57, 55.68], 'クリスチャン10世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 3, 0.15, 70, 2, 20, 5, 'DIPLOMATIC', null],
    ['ノルウェー', 'ノルウェー王国', '#00285e', [10.75, 59.91], 'ホーコン7世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 2.5, 0.13, 65, 2, 15, 5, 'DIPLOMATIC', null],
    ['スウェーデン', 'スウェーデン王国', '#006aa7', [18.07, 59.33], 'グスタフ5世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 5.7, 0.13, 80, 2, 40, 8, 'BALANCED', null],
    ['セルビア', 'セルビア王国', '#0c4076', [20.46, 44.82], 'ペータル1世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '農本主義', 4.5, 0.05, 30, 1, 150, 0, 'AGGRESSIVE', null],
    ['モンテネグロ', 'モンテネグロ王国', '#c40308', [19.26, 42.44], 'ニコラ1世', '太陽神教', '権威主義', '絶対君主制', '君主', '単一国家', '農本主義', 0.5, 0.04, 15, 1, 30, 0, 'AGGRESSIVE', null],
    ['アルバニア', 'アルバニア公国', '#a6121d', [19.82, 41.33], 'ヴィート', '海霊信仰', '権威主義', '立憲君主制', '君主', '単一国家', '農本主義', 0.8, 0.03, 10, 1, 10, 0, 'BALANCED', null],
    ['ギリシャ', 'ギリシャ王国', '#0d5eaf', [23.73, 37.98], 'コンスタンティノス1世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '混合経済', 4.8, 0.06, 35, 1, 80, 8, 'BALANCED', null],
    ['ブルガリア', 'ブルガリア王国', '#00966e', [23.32, 42.7], 'フェルディナント1世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '農本主義', 4.8, 0.05, 30, 1, 120, 2, 'AGGRESSIVE', null],
    ['ルーマニア', 'ルーマニア王国', '#002b7f', [26.1, 44.43], 'カロル1世', '太陽神教', '権威主義', '立憲君主制', '君主', '単一国家', '農本主義', 7.9, 0.06, 40, 1, 120, 4, 'BALANCED', null],
    ['ペルシャ', 'ペルシャ帝国', '#239f40', [51.42, 35.69], 'アフマド・シャー', '海霊信仰', '権威主義', '立憲君主制', '君主', '単一国家', '農本主義', 11, 0.04, 25, 1, 30, 1, 'BALANCED', null],
    ['アフガニスタン', 'アフガニスタン首長国', '#000000', [69.21, 34.53], 'ハビーブッラー', '海霊信仰', '権威主義', '絶対君主制', '君主', '単一国家', '農本主義', 6, 0.03, 15, 1, 40, 0, 'BALANCED', null],
    ['シャム', 'シャム王国', '#a51931', [100.5, 13.76], 'ラーマ6世', '自然の秩序', '権威主義', '絶対君主制', '君主', '単一国家', '農本主義', 8.3, 0.05, 30, 1, 30, 3, 'DIPLOMATIC', null],
    ['エチオピア', 'エチオピア帝国', '#078930', [38.76, 9.03], 'リジ・イヤス', '太陽神教', '権威主義', '絶対君主制', '君主', '単一国家', '農本主義', 12, 0.03, 15, 1, 60, 0, 'BALANCED', null],
    ['リベリア', 'リベリア共和国', '#002868', [-10.8, 6.3], 'ハワード', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 1.5, 0.03, 10, 1, 5, 0, 'DIPLOMATIC', null],
    ['カナダ', 'カナダ自治領', '#d52b1e', [-75.7, 45.42], 'ジョージ5世', '太陽神教', '民主主義', '議院内閣制', '国民', '連邦国家', '混合経済', 7.9, 0.16, 85, 2, 30, 5, 'DIPLOMATIC', 'イギリス'],
    ['オーストラリア', 'オーストラリア連邦', '#00843d', [149.13, -35.28], 'ジョージ5世', '太陽神教', '民主主義', '議院内閣制', '国民', '連邦国家', '混合経済', 5, 0.17, 85, 2, 30, 8, 'DIPLOMATIC', 'イギリス'],
    ['ニュージーランド', 'ニュージーランド自治領', '#00247d', [174.78, -41.29], 'ジョージ5世', '太陽神教', '民主主義', '議院内閣制', '国民', '単一国家', '混合経済', 1.1, 0.17, 70, 2, 10, 3, 'DIPLOMATIC', 'イギリス'],
    ['南アフリカ', '南アフリカ連邦', '#007749', [28.19, -25.75], 'ジョージ5世', '太陽神教', '民主主義', '議院内閣制', '国民', '単一国家', '混合経済', 6, 0.10, 70, 2, 30, 2, 'DIPLOMATIC', 'イギリス'],
    ['メキシコ', 'メキシコ合衆国', '#006847', [-99.13, 19.43], 'ウエルタ', '太陽神教', '権威主義', '個人独裁制', '独裁者', '連邦国家', '混合経済', 15, 0.06, 45, 1, 60, 4, 'BALANCED', null],
    ['グアテマラ', 'グアテマラ共和国', '#4997d0', [-90.51, 14.63], 'カブレラ', '太陽神教', '権威主義', '個人独裁制', '独裁者', '単一国家', '農本主義', 2, 0.04, 20, 1, 15, 0, 'BALANCED', null],
    ['キューバ', 'キューバ共和国', '#002a8f', [-82.37, 23.11], 'メノカル', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 2.5, 0.07, 35, 1, 10, 1, 'DIPLOMATIC', null],
    ['ハイチ', 'ハイチ共和国', '#00209f', [-72.34, 18.54], '-', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 2, 0.03, 12, 1, 8, 0, 'BALANCED', null],
    ['コロンビア', 'コロンビア共和国', '#fcd116', [-74.08, 4.71], 'レストレポ', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 5.5, 0.05, 30, 1, 20, 1, 'BALANCED', null],
    ['ベネズエラ', 'ベネズエラ合衆国', '#cf142b', [-66.9, 10.48], 'ゴメス', '太陽神教', '権威主義', '個人独裁制', '独裁者', '連邦国家', '農本主義', 2.8, 0.05, 30, 1, 15, 1, 'BALANCED', null],
    ['エクアドル', 'エクアドル共和国', '#ffdd00', [-78.52, -0.18], 'プラサ', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 1.5, 0.04, 18, 1, 10, 0, 'BALANCED', null],
    ['ペルー', 'ペルー共和国', '#d91023', [-77.04, -12.05], 'ベナビデス', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 4.5, 0.05, 30, 1, 20, 2, 'BALANCED', null],
    ['ブラジル', 'ブラジル合衆国', '#009c3b', [-43.21, -22.91], 'フォンセカ', '太陽神教', '民主主義', '大統領制', '国民', '連邦国家', '農本主義', 24, 0.06, 50, 1, 50, 12, 'DIPLOMATIC', null],
    ['ボリビア', 'ボリビア共和国', '#d52b1e', [-68.15, -16.5], 'モンテス', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 2.5, 0.04, 20, 1, 15, 0, 'BALANCED', null],
    ['パラグアイ', 'パラグアイ共和国', '#d52b1e', [-57.63, -25.26], 'シャエレル', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 1, 0.04, 18, 1, 10, 0, 'BALANCED', null],
    ['ウルグアイ', 'ウルグアイ東方共和国', '#0038a8', [-56.16, -34.9], 'バジェ', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 1.3, 0.09, 45, 2, 8, 1, 'DIPLOMATIC', null],
    ['アルゼンチン', 'アルゼンチン共和国', '#74acdf', [-58.44, -34.6], 'サエンス・ペーニャ', '太陽神教', '民主主義', '大統領制', '国民', '連邦国家', '農本主義', 7.9, 0.11, 65, 2, 40, 8, 'DIPLOMATIC', null],
    ['チリ', 'チリ共和国', '#d52b1e', [-70.67, -33.45], 'バロス・ルコ', '太陽神教', '民主主義', '大統領制', '国民', '単一国家', '農本主義', 3.6, 0.09, 55, 2, 30, 8, 'BALANCED', null]
];
// 国境多角形（後ろのものが上書きする）。植民地も宗主国に含める。
const WW1_TERRITORY = {
    'ロシア': ['19,55 24,58 28,59 30,60 28,66 25,68 31,70 45,67 60,69 75,72 90,75 105,77 120,73 140,72 160,70 178,66 178,64 170,60 162,61 160,56 156,51 150,59 143,52 142,47 140,45 135,44 132,43 130,42 127,42 122,42 110,42 100,42 90,42 82,45 75,42 70,42 62,42 55,42 48,42 44,42 40,43 38,47 32,46 28,45 24,50 22,52 19,55',
        '48,42 55,42 62,42 70,42 75,42 82,45 90,42 100,42 110,42 122,42 120,50 110,51 100,50 90,50 82,50 75,50 68,51 60,51 52,51 48,47 48,42',
        '19,55 21,60 24,65 28,66 30,60 28,59 24,58 19,55'],
    '中国': ['75,42 82,45 90,42 100,42 110,42 122,42 127,42 126,38 122,38 120,35 122,31 121,28 117,24 112,22 108,21 106,22 100,22 97,28 92,28 85,28 80,30 78,35 75,39 75,42',
        '75,39 78,35 80,30 85,28 92,28 97,28 95,33 90,35 82,36 75,39'],
    '日本': ['129,31 132,33 135,34 138,35 140,36 141,39 141,45 145,44 143,42 140,42 139,38 136,35 132,33 129,32 129,31',
        '126,38 128,40 130,42 130,43 128,43 126,41 126,38', '120,25 122,25 121,22 120,23 120,25',
        '142,46 143,50 143,54 142,50 142,46'],
    'イギリス': ['-11,52 -5,50 -2,51 1,51 1,53 0,55 -2,58 -6,58 -8,55 -10,55 -11,52',
        '68,23 72,20 75,12 77,8 80,13 86,20 89,22 92,22 95,17 98,14 98,10 100,6 103,2 104,8 100,10 97,16 94,18 92,24 88,28 80,30 75,35 70,35 66,25 68,23',
        '25,32 32,31 34,28 36,22 38,18 40,15 43,12 48,11 51,12 51,10 46,5 42,-2 40,-8 38,-14 35,-18 33,-22 31,-26 28,-29 25,-29 22,-28 20,-26 22,-20 24,-15 28,-10 30,-4 31,2 32,8 30,14 27,20 25,26 25,32',
        '-17,15 -13,10 -8,5 -2,5 3,6 6,4 9,4 9,7 6,10 0,12 -8,14 -13,15 -17,15',
        '95,16 98,14 100,10 103,2 105,1 108,4 110,2 109,0 103,-2 100,2 97,8 95,14 95,16',
        '109,0 113,5 117,7 119,2 118,-2 116,0 112,2 109,0',
        '-62,10 -58,8 -54,6 -52,5 -56,3 -60,6 -62,10'],
    'フランス': ['-5,44 -2,44 0,44 3,43 7,44 8,47 6,49 5,50 2,51 0,50 -2,50 -5,48 -2,47 -5,44',
        '-17,15 -16,20 -13,28 -9,31 -6,35 -2,35 3,37 10,37 11,34 12,32 10,25 8,18 5,12 0,10 -8,12 -13,14 -17,15',
        '0,10 5,12 8,18 10,25 12,32 20,32 24,30 24,20 22,12 18,8 12,5 8,4 4,6 0,8 0,10',
        '18,8 22,12 24,20 24,12 22,4 18,0 12,-4 12,-10 14,-16 12,-18 12,-10 13,-5 12,0 15,4 18,8',
        '43,-13 47,-14 50,-18 48,-23 46,-25 44,-24 43,-19 43,-13',
        '100,22 106,22 108,19 109,14 107,9 104,8 102,12 100,16 100,22',
        '-54,6 -52,5 -54,2 -57,4 -54,6'],
    'ドイツ': ['6,50 6,53 8,54 14,54 18,55 21,55 22,54 20,52 18,50 15,51 12,50 9,49 7,49 6,50',
        '12,-18 12,-23 14,-27 17,-29 20,-26 22,-28 20,-22 18,-18 14,-17 12,-18',
        '9,4 9,-1 12,-4 14,-5 18,-5 18,0 15,4 12,5 9,4',
        '36,-5 39,-7 40,-11 38,-14 35,-12 33,-8 33,-2 36,-3 36,-5',
        '131,-1 136,-2 141,-3 141,-8 136,-6 132,-4 131,-1'],
    'オーストリア': ['10,47 14,47 17,48 19,50 22,52 24,50 26,48 28,48 26,45 23,44 20,45 18,45 15,45 13,46 10,47'],
    'イタリア': ['7,44 8,47 12,47 14,46 16,42 18,40 17,40 16,38 16,40 14,42 12,44 10,44 8,44 7,44',
        '10,37 11,34 20,32 25,32 24,28 18,29 12,32 10,34 10,37',
        '38,18 40,15 43,12 44,11 41,12 39,15 38,18', '43,11 48,11 51,12 51,10 47,6 44,8 43,11'],
    'オスマン': ['26,41 28,42 32,42 36,42 41,42 44,40 44,38 48,36 48,32 50,29 48,30 45,29 42,37 36,36 30,36 27,37 26,39 26,41',
        '34,31 36,28 39,21 41,16 43,12 45,13 50,15 55,17 59,22 58,23 54,24 50,26 48,30 45,29 42,32 38,34 36,34 34,31',
        '19,42 23,41 26,41 26,39 23,38 21,39 19,41 19,42'],
    'スペイン': ['-9,44 -2,44 0,44 3,43 3,42 0,39 -2,37 -6,36 -9,37 -9,44',
        '-17,15 -16,21 -13,28 -10,29 -10,24 -14,20 -17,15', '-6,35 -2,35 0,35 -2,34 -6,34 -6,35'],
    'ポルトガル': ['-9,44 -8,44 -7,42 -7,37 -9,37 -9,44',
        '12,-18 14,-17 18,-18 20,-22 20,-26 17,-29 14,-27 12,-23 12,-18',
        '33,-22 35,-18 39,-16 40,-11 38,-14 35,-19 33,-24 33,-22',
        '-17,12 -13,10 -12,8 -15,11 -17,12'],
    'ベルギー': ['3,50 6,50 6,52 4,52 3,51 3,50',
        '12,-5 14,-5 18,-5 22,-4 24,-8 24,-13 22,-16 18,-16 14,-12 13,-8 12,-5'],
    'オランダ': ['4,52 7,52 7,53 5,53 4,52',
        '95,5 99,2 103,-2 106,-6 110,-7 114,-7 114,-9 108,-8 104,-5 100,-1 96,3 95,5',
        '109,0 113,5 117,7 119,2 118,-2 114,-3 110,-3 109,0',
        '119,0 121,1 123,0 121,-2 120,-5 119,-3 119,0',
        '-57,6 -54,6 -54,2 -58,4 -57,6'],
    'スイス': ['6,47 8,48 10,47 10,46 7,46 6,47'],
    'デンマーク': ['8,55 10,58 12,56 13,55 10,54 8,55', '-45,60 -40,65 -32,70 -22,72 -20,76 -32,80 -50,79 -56,73 -53,65 -45,60',
        '-22,64 -15,64 -14,66 -21,66 -22,64'],
    'ノルウェー': ['5,58 5,60 8,62 11,65 14,67 18,69 25,71 31,70 28,67 24,65 21,63 18,60 12,59 8,58 5,58'],
    'スウェーデン': ['11,56 12,58 14,60 17,61 20,64 23,66 25,68 21,66 18,62 16,58 13,55 11,56'],
    'セルビア': ['19,45 22,45 23,44 22,42 21,42 20,43 19,44 19,45'],
    'モンテネグロ': ['18,43 20,43 20,42 19,42 18,42 18,43'],
    'アルバニア': ['19,42 21,42 21,40 20,40 19,41 19,42'],
    'ギリシャ': ['20,40 23,40 24,38 24,36 22,37 21,38 20,40'],
    'ブルガリア': ['22,44 26,44 28,44 28,42 26,42 23,42 22,43 22,44'],
    'ルーマニア': ['22,48 26,48 28,48 29,46 28,44 26,44 23,44 22,46 22,48'],
    'ペルシャ': ['44,38 48,38 54,38 61,36 63,30 61,25 57,27 52,28 49,30 48,32 46,35 44,38'],
    'アフガニスタン': ['61,36 66,36 70,36 74,37 73,34 70,30 66,29 61,30 61,36'],
    'シャム': ['98,16 100,16 102,15 104,14 105,10 103,8 101,6 99,8 98,13 98,16'],
    'エチオピア': ['33,14 38,15 43,12 44,8 41,4 38,3 34,6 33,10 33,14'],
    'リベリア': ['-12,8 -8,7 -7,5 -9,4 -12,6 -12,8'],
    'カナダ': ['-141,70 -125,70 -115,68 -100,69 -92,66 -85,66 -82,62 -79,58 -77,55 -65,50 -60,46 -66,44 -70,44 -75,45 -79,44 -84,47 -89,48 -95,49 -110,49 -123,49 -128,52 -133,57 -140,60 -141,64 -141,70',
        '-110,69 -95,69 -85,67 -80,70 -88,72 -105,72 -110,69'],
    'オーストラリア': ['113,-22 114,-27 115,-33 118,-35 124,-33 130,-32 135,-35 138,-36 140,-38 145,-38 148,-38 151,-34 153,-29 153,-25 151,-21 147,-19 144,-15 142,-11 141,-13 142,-17 139,-18 136,-15 136,-12 132,-11 129,-14 126,-14 122,-17 118,-20 114,-21 113,-22',
        '141,-3 146,-6 150,-9 147,-9 143,-8 141,-8 141,-3'],
    'ニュージーランド': ['167,-46 170,-44 173,-42 174,-40 176,-38 178,-37 176,-37 174,-38 173,-40 171,-42 169,-45 167,-46'],
    '南アフリカ': ['17,-29 20,-26 22,-28 25,-29 28,-29 31,-26 33,-27 30,-31 26,-34 20,-35 18,-33 17,-29',
        '20,-26 22,-22 24,-18 25,-15 28,-15 28,-20 25,-24 22,-28 20,-26'],
    'アメリカ': ['-125,49 -110,49 -95,49 -89,48 -84,47 -79,44 -75,45 -70,44 -70,42 -74,39 -76,35 -79,33 -81,31 -81,25 -83,28 -85,30 -89,30 -94,29 -97,26 -99,27 -104,29 -108,32 -114,33 -117,33 -121,35 -124,40 -124,46 -125,49',
        '-168,66 -158,71 -141,70 -141,64 -140,60 -150,60 -158,58 -162,61 -166,60 -168,66',
        '120,18 122,18 122,15 124,11 126,9 126,7 123,7 122,9 120,12 119,15 120,18'],
    'メキシコ': ['-117,33 -114,33 -108,32 -104,29 -99,27 -97,26 -97,23 -94,19 -91,19 -90,21 -87,21 -88,18 -92,15 -96,16 -101,18 -105,20 -108,23 -110,24 -114,29 -117,33'],
    'グアテマラ': ['-92,15 -88,18 -88,14 -86,13 -83,9 -84,12 -88,14 -92,15'],
    'キューバ': ['-85,23 -80,23 -76,21 -74,20 -77,21 -82,22 -85,22 -85,23'],
    'ハイチ': ['-74,20 -69,19 -68,18 -71,18 -74,18 -74,20'],
    'コロンビア': ['-77,7 -75,10 -72,12 -68,11 -67,7 -70,4 -74,0 -77,1 -77,4 -77,7'],
    'ベネズエラ': ['-72,12 -68,11 -62,10 -60,8 -62,5 -67,5 -70,7 -72,10 -72,12'],
    'エクアドル': ['-81,-1 -77,1 -74,0 -75,-4 -79,-5 -81,-4 -81,-1'],
    'ペルー': ['-79,-5 -75,-4 -70,-7 -69,-12 -70,-18 -70,-20 -75,-15 -77,-12 -79,-8 -79,-5'],
    'ブラジル': ['-74,0 -70,4 -67,5 -62,5 -56,3 -52,0 -50,-2 -44,-3 -35,-8 -37,-12 -39,-16 -40,-22 -46,-24 -49,-29 -53,-33 -57,-34 -58,-30 -57,-22 -58,-16 -62,-11 -66,-9 -70,-8 -73,-5 -74,0'],
    'ボリビア': ['-70,-12 -66,-11 -62,-14 -58,-16 -58,-22 -62,-22 -66,-22 -69,-19 -70,-18 -70,-12'],
    'パラグアイ': ['-62,-22 -58,-22 -56,-25 -55,-28 -57,-29 -60,-28 -62,-25 -62,-22'],
    'ウルグアイ': ['-58,-30 -53,-33 -53,-35 -57,-35 -58,-33 -58,-30'],
    'アルゼンチン': ['-70,-20 -66,-22 -62,-22 -60,-28 -57,-29 -57,-35 -58,-38 -62,-39 -65,-41 -65,-45 -67,-49 -68,-52 -68,-55 -71,-55 -73,-50 -73,-44 -72,-38 -71,-32 -70,-26 -70,-20'],
    'チリ': ['-70,-18 -70,-20 -70,-26 -71,-32 -72,-38 -73,-44 -74,-50 -74,-53 -71,-54 -71,-50 -72,-44 -71,-38 -70,-30 -69,-22 -69,-18 -70,-18']
};
// 山脈（地形として上書き）
const WW1_MOUNTAINS = [
    '6,44 10,47 14,47 16,46 12,45 7,44 6,44', // アルプス
    '-2,43 3,43 2,42 -2,42 -2,43', // ピレネー
    '-8,35 -2,35 -4,33 -8,32 -8,35', // アトラス
    '36,39 42,39 45,37 40,37 36,38 36,39', // アナトリア東部
    '44,33 50,32 54,30 52,29 46,31 44,33', // ザグロス
    '68,35 74,36 78,34 72,33 68,34 68,35', // ヒンドゥークシュ
    '72,35 80,31 88,28 96,29 94,27 86,26 78,29 72,33 72,35', // ヒマラヤ
    '96,29 100,27 102,24 99,23 96,26 96,29',
    '38,10 42,9 43,7 39,7 38,10', // エチオピア高原
    '-72,10 -70,4 -72,-4 -70,-12 -68,-20 -66,-28 -68,-36 -70,-44 -72,-50 -74,-50 -73,-42 -72,-34 -71,-26 -70,-18 -73,-10 -75,-4 -74,3 -74,9 -72,10', // アンデス
    '-125,55 -120,50 -114,44 -110,38 -107,32 -106,26 -108,24 -111,30 -114,36 -118,43 -122,49 -126,54 -125,55', // ロッキー
    '-82,36 -78,39 -76,42 -79,43 -82,39 -83,36 -82,36', // アパラチア
    '40,44 46,43 48,42 42,41 40,43 40,44', // カフカス
    '56,52 60,55 62,62 60,66 57,60 55,54 56,52', // ウラル
    '86,50 96,51 104,50 100,48 90,48 86,50', // アルタイ・サヤン
    '130,36 136,36 138,38 134,38 130,37 130,36' // 日本アルプス付近
];
const WW1_ALLIANCES = [
    { name: '三国協商', color: '#2a6fd4', members: ['フランス', 'ロシア', 'イギリス', 'セルビア', 'モンテネグロ', '日本'] },
    { name: '三国同盟', color: '#8a6d1f', members: ['ドイツ', 'オーストリア', 'イタリア'] }
];
const WW1_RELATIONS = [
    ['ドイツ', 'オーストリア', 80], ['フランス', 'ロシア', 70], ['イギリス', 'フランス', 60],
    ['イギリス', 'ロシア', 40], ['イギリス', '日本', 60], ['ロシア', 'セルビア', 70],
    ['ドイツ', 'フランス', -70], ['ドイツ', 'ロシア', -60], ['ドイツ', 'イギリス', -50],
    ['ドイツ', 'ベルギー', -30], ['ドイツ', '日本', -40], ['オーストリア', 'セルビア', -90],
    ['オーストリア', 'ロシア', -70], ['オーストリア', 'イタリア', -30],
    ['オーストリア', 'ルーマニア', -40], ['オスマン', 'ロシア', -60],
    ['オスマン', 'ギリシャ', -60], ['ブルガリア', 'セルビア', -60],
    ['イタリア', 'フランス', 10], ['アメリカ', 'イギリス', 30],
    ['アメリカ', 'ドイツ', -10], ['中国', '日本', -40], ['中国', 'ロシア', -20]
];

function parsePolygon(text) {
    return text.trim().split(/\s+/).map(pair => pair.split(',').map(Number));
}
function pointInPolygon(lon, lat, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > lat) !== (yj > lat)
            && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

function buildWW1() {
    const size = 256;
    const state = blankState(size);
    state.year = 1914;
    state.worldTension = 75;
    state.isDemocracyAwakened = true;
    state.isSocialismSprouted = true;
    const rand = mulberry32(19140728);
    const lonOf = x => (x + 0.5) / size * 360 - 180;
    const latOf = y => 78 - (y + 0.5) / size * 136;
    const landPolys = WW1_LAND.map(parsePolygon);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const lon = lonOf(x), lat = latOf(y);
        if (landPolys.some(p => pointInPolygon(lon, lat, p))) state.grid[y * size + x] = 1;
    }
    // 国家を作る
    const byBase = {};
    WW1_NATIONS.forEach((row, i) => {
        const [baseName, name, color, capital, leader, religion, sysBroad, sysDetailed,
            sovereign, stateStruct, ecoIdeology, popM, gdpPerPop, industry, tech,
            soldiersK, ships, aiDoctrine] = row;
        const n = newNation({
            id: i, baseName, name, nameAuto: false, color, leader, religion,
            cultureType: 'ALPHABET', sysBroad, sysDetailed, sovereign, stateStruct,
            ecoIdeology, pop: Math.floor(popM * 1000), gdp: Math.floor(popM * 1000 * gdpPerPop),
            industry, tech, stability: 80, governance: 60,
            soldiers: soldiersK, soldierQuality: 1, equipQuality: tech >= 2 ? 1.1 : 0.8,
            tanks: 0, ships, aiDoctrine,
            capitalLonLat: capital
        });
        byBase[baseName] = n;
        state.nations.push(n);
    });
    state.nationIdCounter = state.nations.length;
    WW1_NATIONS.forEach(row => {
        if (row[18] && byBase[row[18]]) byBase[row[0]].masterId = byBase[row[18]].id;
    });
    // 国境を塗る（表の順に上書き。小国・植民地の境界を後から効かせるため
    // 領土面積の小さい国を後に回す）
    const order = Object.keys(WW1_TERRITORY).sort((a, b) => {
        const area = name => WW1_TERRITORY[name].reduce((sum, text) => {
            const p = parsePolygon(text);
            const lons = p.map(q => q[0]), lats = p.map(q => q[1]);
            return sum + (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats));
        }, 0);
        return area(b) - area(a);
    });
    const paintPolys = (baseName, polys) => {
        const nation = byBase[baseName];
        if (!nation) return;
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
            const idx = y * size + x;
            if (state.grid[idx] === 0) continue;
            if (polys.some(p => pointInPolygon(lonOf(x), latOf(y), p))) {
                state.ownerGrid[idx] = nation.id;
            }
        }
    };
    order.forEach(baseName => paintPolys(baseName, WW1_TERRITORY[baseName].map(parsePolygon)));
    // 本国（各国の最初の多角形）は小さい国から塗り直し、植民地を持つ国の
    // 本国が近隣大国に上書きされないようにする
    const metroArea = name => {
        const p = parsePolygon(WW1_TERRITORY[name][0]);
        const lons = p.map(q => q[0]), lats = p.map(q => q[1]);
        return (Math.max(...lons) - Math.min(...lons)) * (Math.max(...lats) - Math.min(...lats));
    };
    [...order].sort((a, b) => metroArea(b) - metroArea(a)).forEach(baseName =>
        paintPolys(baseName, [parsePolygon(WW1_TERRITORY[baseName][0])]));
    // 無主地は最も近い所有タイルの国へ（島・境界の隙間を埋める）
    const queue = [];
    for (let i = 0; i < size * size; i++) {
        if (state.grid[i] !== 0 && state.ownerGrid[i] !== -1) queue.push(i);
    }
    for (let head = 0; head < queue.length; head++) {
        const idx = queue[head];
        const cx = idx % size, cy = Math.floor(idx / size);
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
            if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
            const nIdx = ny * size + nx;
            if (state.grid[nIdx] === 0 || state.ownerGrid[nIdx] !== -1) continue;
            state.ownerGrid[nIdx] = state.ownerGrid[idx];
            queue.push(nIdx);
        }
    }
    for (let i = 0; i < size * size; i++) {
        if (state.grid[i] === 0 || state.ownerGrid[i] !== -1) continue;
        let best = null, bestD = Infinity;
        state.nations.forEach(n => {
            const [clon, clat] = n.capitalLonLat;
            const d = (lonOf(i % size) - clon) ** 2 + (latOf(Math.floor(i / size)) - clat) ** 2;
            if (d < bestD) { bestD = d; best = n; }
        });
        if (best) state.ownerGrid[i] = best.id;
    }
    // 地形（標高・川・気候）を生成し、実在の山脈を重ねる
    generateTerrainFeatures(state, rand);
    // 自動生成の山は内陸に固まりすぎるので、実在の山脈以外はほぼ戻す
    for (let i = 0; i < size * size; i++) {
        if (state.grid[i] === 2 && state.elevationGrid[i] < 0.93) state.grid[i] = 1;
    }
    const mountainPolys = WW1_MOUNTAINS.map(parsePolygon);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (state.grid[idx] === 0) continue;
        if (mountainPolys.some(p => pointInPolygon(lonOf(x), latOf(y), p))) {
            state.grid[idx] = 2;
            state.elevationGrid[idx] = Math.max(state.elevationGrid[idx], 0.8);
        }
    }
    generateClimate(state, rand);
    // 首都（自国領で最も近いタイル）と都市
    state.nations.forEach(n => {
        const tiles = tilesOf(state, n.id);
        if (!tiles.length) return;
        const [clon, clat] = n.capitalLonLat;
        const cx = (clon + 180) / 360 * size, cy = (78 - clat) / 136 * size;
        let best = tiles[0], bestD = Infinity;
        tiles.forEach(t => {
            const dx = (t % size) - cx, dy = Math.floor(t / size) - cy;
            const d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = t; }
        });
        n.capitalTile = best;
        autoCities(state, n, rand);
        // 首都名は国名ではなく首都都市名にする
        const capitalNames = {
            'ドイツ': 'ベルリン', 'オーストリア': 'ウィーン', 'フランス': 'パリ',
            'イギリス': 'ロンドン', 'ロシア': 'ペトログラード', 'イタリア': 'ローマ',
            'オスマン': 'コンスタンティノープル', 'アメリカ': 'ワシントン', '日本': '東京',
            '中国': '北京', 'スペイン': 'マドリード', 'ポルトガル': 'リスボン',
            'ベルギー': 'ブリュッセル', 'オランダ': 'アムステルダム', 'スイス': 'ベルン',
            'デンマーク': 'コペンハーゲン', 'ノルウェー': 'クリスチャニア',
            'スウェーデン': 'ストックホルム', 'セルビア': 'ベオグラード',
            'モンテネグロ': 'ツェティニェ', 'アルバニア': 'ドゥラス', 'ギリシャ': 'アテネ',
            'ブルガリア': 'ソフィア', 'ルーマニア': 'ブカレスト', 'ペルシャ': 'テヘラン',
            'アフガニスタン': 'カブール', 'シャム': 'バンコク', 'エチオピア': 'アディスアベバ',
            'リベリア': 'モンロビア', 'カナダ': 'オタワ', 'オーストラリア': 'メルボルン',
            'ニュージーランド': 'ウェリントン', '南アフリカ': 'プレトリア',
            'メキシコ': 'メキシコシティ', 'グアテマラ': 'グアテマラシティ',
            'キューバ': 'ハバナ', 'ハイチ': 'ポルトープランス', 'コロンビア': 'ボゴタ',
            'ベネズエラ': 'カラカス', 'エクアドル': 'キト', 'ペルー': 'リマ',
            'ブラジル': 'リオデジャネイロ', 'ボリビア': 'ラパス', 'パラグアイ': 'アスンシオン',
            'ウルグアイ': 'モンテビデオ', 'アルゼンチン': 'ブエノスアイレス', 'チリ': 'サンティアゴ'
        };
        if (n.cities.length && capitalNames[n.baseName]) n.cities[0].name = capitalNames[n.baseName];
        delete n.capitalLonLat;
    });
    // 同盟と関係
    WW1_ALLIANCES.forEach((a, i) => {
        state.alliances.push({
            id: i, name: a.name, color: a.color,
            leaderId: byBase[a.members[0]] ? byBase[a.members[0]].id : -1
        });
        a.members.forEach(baseName => {
            if (byBase[baseName]) byBase[baseName].allianceId = i;
        });
    });
    state.allianceIdCounter = state.alliances.length;
    WW1_RELATIONS.forEach(([a, b, v]) => {
        if (!byBase[a] || !byBase[b]) return;
        byBase[a].relations[byBase[b].id] = v;
        byBase[b].relations[byBase[a].id] = v;
    });
    return state;
}

// ---------- UI ----------
if (typeof document !== 'undefined') {
    let state = blankState(128);
    randomContinent(state, 0.62, Math.random);
    let selectedNationId = -1;
    let selectedAllianceId = -1;
    let tool = 'terrain';
    let viewMode = 'political';
    let zoom = 1, panX = 0, panY = 0;
    let painting = false, paintButton = 0, lastTile = null, panning = null;

    const $ = id => document.getElementById(id);
    const canvas = $('map');
    const ctx = canvas.getContext('2d');
    const off = document.createElement('canvas');

    const nationById = id => state.nations.find(n => n.id === id);
    const selectedNation = () => nationById(selectedNationId);

    function fitCanvas() {
        const wrap = $('canvas-wrap');
        canvas.width = wrap.clientWidth;
        canvas.height = wrap.clientHeight;
        draw();
    }
    function baseScale() {
        return Math.min(canvas.width / state.width, canvas.height / state.height);
    }
    function tileAt(clientX, clientY) {
        const rect = canvas.getBoundingClientRect();
        const s = baseScale() * zoom;
        const x = Math.floor((clientX - rect.left - panX) / s);
        const y = Math.floor((clientY - rect.top - panY) / s);
        if (x < 0 || x >= state.width || y < 0 || y >= state.height) return null;
        return { x, y, idx: y * state.width + x };
    }

    function draw() {
        if (!canvas.width) return;
        off.width = state.width;
        off.height = state.height;
        const octx = off.getContext('2d');
        const img = octx.createImageData(state.width, state.height);
        const nationsById = {};
        state.nations.forEach(n => { nationsById[n.id] = n; });
        const rgbCache = {};
        const rgb = hex => {
            if (!rgbCache[hex]) {
                const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
                rgbCache[hex] = m
                    ? [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)]
                    : [136, 136, 136];
            }
            return rgbCache[hex];
        };
        for (let i = 0; i < state.grid.length; i++) {
            let color;
            if (viewMode === 'climate') {
                color = CLIMATE_COLORS[state.climateGrid[i]] || CLIMATE_COLORS[0];
            } else if (viewMode === 'elevation') {
                const e = state.grid[i] === 0 ? 0 : state.elevationGrid[i];
                const v = state.grid[i] === 0 ? 26 : Math.floor(40 + e * 200);
                color = state.grid[i] === 0 ? '#1a2a3a'
                    : '#' + [v, Math.floor(v * 0.92), Math.floor(v * 0.8)]
                        .map(c => c.toString(16).padStart(2, '0')).join('');
            } else if (viewMode === 'terrain' || state.grid[i] === 0) {
                color = TERRAIN_COLORS[state.grid[i]];
            } else {
                const owner = nationsById[state.ownerGrid[i]];
                color = owner ? owner.color : '#555f4d';
                if (state.grid[i] === 2) color = '#6b6b6b';
                if (state.grid[i] >= 3) color = TERRAIN_COLORS[state.grid[i]];
            }
            const [r, g, b] = rgb(color);
            img.data[i * 4] = r; img.data[i * 4 + 1] = g;
            img.data[i * 4 + 2] = b; img.data[i * 4 + 3] = 255;
        }
        octx.putImageData(img, 0, 0);
        ctx.fillStyle = '#020205';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const s = baseScale() * zoom;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(off, panX, panY, state.width * s, state.height * s);
        // 国境
        if (viewMode === 'political' && s >= 2) {
            ctx.strokeStyle = 'rgba(0,0,0,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
                const idx = y * state.width + x;
                if (state.grid[idx] === 0) continue;
                if (x + 1 < state.width && state.ownerGrid[idx + 1] !== state.ownerGrid[idx]) {
                    ctx.moveTo(panX + (x + 1) * s, panY + y * s);
                    ctx.lineTo(panX + (x + 1) * s, panY + (y + 1) * s);
                }
                if (y + 1 < state.height && state.ownerGrid[idx + state.width] !== state.ownerGrid[idx]) {
                    ctx.moveTo(panX + x * s, panY + (y + 1) * s);
                    ctx.lineTo(panX + (x + 1) * s, panY + (y + 1) * s);
                }
            }
            ctx.stroke();
        }
        // 都市・首都・選択国
        state.nations.forEach(n => {
            (n.cities || []).forEach((c, i) => {
                const cx = panX + ((c.tileIdx % state.width) + 0.5) * s;
                const cy = panY + (Math.floor(c.tileIdx / state.width) + 0.5) * s;
                ctx.beginPath();
                ctx.arc(cx, cy, i === 0 ? Math.max(3, s * 0.45) : Math.max(1.5, s * 0.22), 0, Math.PI * 2);
                ctx.fillStyle = i === 0 ? '#ffd700' : '#ffffff';
                ctx.fill();
                ctx.strokeStyle = '#000';
                ctx.stroke();
            });
            if (n.id === selectedNationId && n.capitalTile >= 0) {
                const cx = panX + ((n.capitalTile % state.width) + 0.5) * s;
                const cy = panY + (Math.floor(n.capitalTile / state.width) + 0.5) * s;
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(7, s), 0, Math.PI * 2);
                ctx.strokeStyle = '#00f0ff';
                ctx.lineWidth = 2;
                ctx.stroke();
            }
        });
        updateMapInfo();
    }

    function updateMapInfo() {
        const land = state.grid.filter(g => g !== 0).length;
        $('map-info').textContent =
            `${state.width}x${state.height} / 陸地 ${land} / 国 ${state.nations.length} / 同盟 ${state.alliances.length}`;
    }

    function refreshValidation() {
        const { errors, warnings } = validateState(state);
        const el = $('validation');
        if (!errors.length && !warnings.length) {
            el.innerHTML = '<span class="ok">書き出しできます。</span>';
            return;
        }
        const item = (cls, text) => `<li class="${cls}">${text}</li>`;
        el.innerHTML = '<ul>'
            + errors.map(e => item('err', e)).join('')
            + warnings.map(w => item('warn', w)).join('')
            + '</ul>';
    }

    function refreshNationList() {
        const ul = $('nation-list');
        ul.innerHTML = '';
        state.nations.forEach(n => {
            const li = document.createElement('li');
            if (n.id === selectedNationId) li.className = 'is-selected';
            const tiles = tilesOf(state, n.id).length;
            li.innerHTML = `<span class="swatch" style="background:${n.color}"></span>`
                + `<span></span><span class="list-meta">${tiles}タイル</span>`;
            li.children[1].textContent = n.nameAuto ? formalName(n) : n.name;
            li.addEventListener('click', () => selectNation(n.id));
            ul.appendChild(li);
        });
        refreshNationEditor();
        refreshValidation();
    }

    function fillSelect(el, options, value) {
        el.innerHTML = '';
        options.forEach(([v, label]) => {
            const o = document.createElement('option');
            o.value = v; o.textContent = label;
            el.appendChild(o);
        });
        el.value = value;
    }

    function refreshNationEditor() {
        const n = selectedNation();
        $('nation-empty').hidden = !!n;
        $('nation-fields').hidden = !n;
        if (!n) return;
        $('n-baseName').value = n.baseName;
        $('n-name-auto').checked = n.nameAuto;
        $('n-name').value = n.nameAuto ? formalName(n, Object.fromEntries(state.nations.map(x => [x.id, x]))) : n.name;
        $('n-name').disabled = n.nameAuto;
        $('n-color').value = /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : '#888888';
        $('n-leader').value = n.leader;
        $('n-religion').value = n.religion;
        $('n-cultureType').value = n.cultureType;
        fillSelect($('n-sysBroad'), POLITICAL_SYSTEMS.BROAD.map(v => [v, v]), n.sysBroad);
        fillSelect($('n-sysDetailed'),
            (POLITICAL_SYSTEMS.DETAILED[n.sysBroad] || []).map(v => [v, v]), n.sysDetailed);
        fillSelect($('n-sovereign'),
            (POLITICAL_SYSTEMS.SOVEREIGN[n.sysBroad] || []).map(v => [v, v]), n.sovereign);
        fillSelect($('n-stateStruct'), POLITICAL_SYSTEMS.STRUCTURE.map(v => [v, v]), n.stateStruct);
        fillSelect($('n-ecoIdeology'), POLITICAL_SYSTEMS.ECONOMIC.map(v => [v, v]), n.ecoIdeology);
        ['pop', 'gdp', 'industry', 'stability', 'governance', 'soldiers',
            'soldierQuality', 'equipQuality', 'tanks', 'ships'].forEach(key => {
            $('n-' + key).value = n[key];
        });
        $('n-tech').value = n.tech;
        $('n-aiDoctrine').value = n.aiDoctrine;
        fillSelect($('n-masterId'),
            [['-1', 'なし（独立国）'], ...state.nations.filter(o => o.id !== n.id)
                .map(o => [String(o.id), o.nameAuto ? formalName(o) : o.name])],
            String(n.masterId));
        fillSelect($('n-allianceId'),
            [['-1', 'なし'], ...state.alliances.map(a => [String(a.id), a.name])],
            String(n.allianceId));
        $('n-isIsolationist').checked = n.isIsolationist;
        $('n-isGrandEmpire').checked = n.isGrandEmpire;
        const tiles = tilesOf(state, n.id).length;
        $('n-territory-info').textContent =
            `領土 ${tiles}タイル / 都市 ${(n.cities || []).length} / 人口容量の目安 ${Math.floor(tiles * 1000 * (1 + n.tech * 0.5)).toLocaleString()}`;
        fillSelect($('rel-target'),
            state.nations.filter(o => o.id !== n.id)
                .map(o => [String(o.id), o.nameAuto ? formalName(o) : o.name]),
            $('rel-target').value);
        refreshRelationList();
    }

    function refreshRelationList() {
        const n = selectedNation();
        const ul = $('relation-list');
        ul.innerHTML = '';
        if (!n) return;
        Object.entries(n.relations || {}).forEach(([id, v]) => {
            const other = nationById(Number(id));
            if (!other) return;
            const li = document.createElement('li');
            li.textContent = `${other.nameAuto ? formalName(other) : other.name}: ${v}`
                + ((n.atWarWith || []).includes(other.id) ? '（交戦中）' : '');
            ul.appendChild(li);
        });
    }

    function refreshAllianceList() {
        const ul = $('alliance-list');
        ul.innerHTML = '';
        state.alliances.forEach(a => {
            const li = document.createElement('li');
            if (a.id === selectedAllianceId) li.className = 'is-selected';
            const members = state.nations.filter(n => n.allianceId === a.id).length;
            li.innerHTML = `<span class="swatch" style="background:${a.color}"></span>`
                + `<span></span><span class="list-meta">${members}カ国</span>`;
            li.children[1].textContent = a.name;
            li.addEventListener('click', () => { selectedAllianceId = a.id; refreshAllianceList(); });
            ul.appendChild(li);
        });
        const a = state.alliances.find(x => x.id === selectedAllianceId);
        $('alliance-fields').hidden = !a;
        if (a) {
            $('a-name').value = a.name;
            $('a-color').value = /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#888888';
            fillSelect($('a-leaderId'),
                state.nations.filter(n => n.allianceId === a.id)
                    .map(n => [String(n.id), n.nameAuto ? formalName(n) : n.name]),
                String(a.leaderId));
        }
        refreshValidation();
    }

    function refreshAll() {
        $('world-size').value = String(state.width);
        $('world-year').value = state.year;
        $('world-scenario').value = state.scenario;
        $('world-tension').value = state.worldTension;
        $('world-democracy').checked = state.isDemocracyAwakened;
        $('world-socialism').checked = state.isSocialismSprouted;
        refreshNationList();
        refreshAllianceList();
        draw();
    }

    function selectNation(id) {
        selectedNationId = id;
        refreshNationList();
        draw();
    }

    function addNationAt(tileIdx) {
        const id = state.nationIdCounter++;
        const hue = Math.floor(Math.random() * 360);
        const n = newNation({
            id, baseName: '国家' + (id + 1),
            color: '#' + [0, 1, 2].map(i => {
                const c = Math.round(255 * (0.35 + 0.45 * Math.abs(Math.sin((hue + i * 120) * Math.PI / 180))));
                return c.toString(16).padStart(2, '0');
            }).join(''),
            capitalTile: tileIdx >= 0 ? tileIdx : -1,
            cities: tileIdx >= 0 ? [{ name: '国家' + (id + 1) + '府', tileIdx }] : []
        });
        if (tileIdx >= 0 && state.grid[tileIdx] !== 0) state.ownerGrid[tileIdx] = id;
        state.nations.push(n);
        selectNation(id);
        return n;
    }

    function flood(startIdx, match, apply) {
        const stack = [startIdx];
        const seen = new Set([startIdx]);
        while (stack.length) {
            const idx = stack.pop();
            apply(idx);
            const cx = idx % state.width, cy = Math.floor(idx / state.width);
            for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
                if (nx < 0 || nx >= state.width || ny < 0 || ny >= state.height) continue;
                const nIdx = ny * state.width + nx;
                if (!seen.has(nIdx) && match(nIdx)) { seen.add(nIdx); stack.push(nIdx); }
            }
        }
    }

    function paintAt(tile, erase) {
        const radius = int($('brush-size').value, 2);
        const fill = $('brush-fill').checked;
        const applyOne = idx => {
            if (tool === 'terrain') {
                const v = erase ? 0 : int($('brush-terrain').value, 1);
                state.grid[idx] = v;
                if (v === 0) { state.ownerGrid[idx] = -1; state.elevationGrid[idx] = 0; state.climateGrid[idx] = 0; }
                else if (state.climateGrid[idx] === 0) state.climateGrid[idx] = 3;
                if (v === 2) state.elevationGrid[idx] = Math.max(state.elevationGrid[idx], 0.8);
            } else if (tool === 'elevation') {
                if (state.grid[idx] === 0) return;
                const mode = $('brush-elevation').value;
                const value = num($('brush-elevation-value').value, 0.5);
                if (mode === 'raise') state.elevationGrid[idx] = clamp(state.elevationGrid[idx] + 0.05, 0, 1);
                else if (mode === 'lower') state.elevationGrid[idx] = clamp(state.elevationGrid[idx] - 0.05, 0, 1);
                else state.elevationGrid[idx] = value;
                if (state.elevationGrid[idx] > 0.86 && state.grid[idx] === 1) state.grid[idx] = 2;
            } else if (tool === 'climate') {
                if (state.grid[idx] !== 0) state.climateGrid[idx] = int($('brush-climate').value, 3);
            } else if (tool === 'territory') {
                const n = selectedNation();
                if (n && state.grid[idx] !== 0) state.ownerGrid[idx] = erase ? -1 : n.id;
            } else if (tool === 'eraseTerritory') {
                state.ownerGrid[idx] = -1;
            }
        };
        if (fill && (tool === 'terrain' || tool === 'territory' || tool === 'eraseTerritory')) {
            if (tool === 'terrain') {
                const from = state.grid[tile.idx];
                flood(tile.idx, i => state.grid[i] === from, applyOne);
            } else {
                const from = state.ownerGrid[tile.idx];
                flood(tile.idx, i => state.grid[i] !== 0 && state.ownerGrid[i] === from, applyOne);
            }
        } else {
            for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
                if (dx * dx + dy * dy > radius * radius + radius) continue;
                const x = tile.x + dx, y = tile.y + dy;
                if (x < 0 || x >= state.width || y < 0 || y >= state.height) continue;
                applyOne(y * state.width + x);
            }
        }
        draw();
        refreshValidation();
    }

    function clickAt(tile) {
        if (tool === 'pick') {
            const owner = state.ownerGrid[tile.idx];
            if (owner !== -1) selectNation(owner);
        } else if (tool === 'addNation') {
            if (state.grid[tile.idx] === 0) { alert('陸地をクリックしてください。'); return; }
            addNationAt(tile.idx);
            draw();
        } else if (tool === 'capital') {
            const n = selectedNation();
            if (!n) { alert('先に国を選択してください。'); return; }
            if (state.grid[tile.idx] === 0) return;
            state.ownerGrid[tile.idx] = n.id;
            n.capitalTile = tile.idx;
            n.cities = (n.cities || []).filter(c => c.tileIdx !== tile.idx);
            n.cities.unshift({ name: n.baseName + '府', tileIdx: tile.idx });
            refreshNationList(); draw();
        } else if (tool === 'city') {
            const n = selectedNation();
            if (!n) { alert('先に国を選択してください。'); return; }
            if (state.ownerGrid[tile.idx] !== n.id) {
                alert('自国領をクリックしてください（領土を塗ってから都市を置きます）。');
                return;
            }
            if (!(n.cities || []).some(c => c.tileIdx === tile.idx)) {
                n.cities.push({ name: n.baseName + '市' + n.cities.length, tileIdx: tile.idx });
            }
            refreshNationList(); draw();
        } else if (tool === 'deleteCity') {
            state.nations.forEach(n => {
                n.cities = (n.cities || []).filter(c => c.tileIdx !== tile.idx);
                if (n.capitalTile === tile.idx) {
                    n.capitalTile = n.cities.length ? n.cities[0].tileIdx : -1;
                }
            });
            refreshNationList(); draw();
        }
    }

    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
        canvas.setPointerCapture(e.pointerId);
        const tile = tileAt(e.clientX, e.clientY);
        if (tool === 'pan' || e.button === 1) {
            panning = { x: e.clientX - panX, y: e.clientY - panY };
            return;
        }
        if (!tile) return;
        if (['terrain', 'elevation', 'climate', 'territory', 'eraseTerritory'].includes(tool)) {
            painting = true;
            paintButton = e.button;
            lastTile = tile;
            paintAt(tile, e.button === 2);
        } else {
            clickAt(tile);
        }
    });
    canvas.addEventListener('pointermove', e => {
        const tile = tileAt(e.clientX, e.clientY);
        if (tile) {
            const owner = nationById(state.ownerGrid[tile.idx]);
            $('cursor-info').textContent = `(${tile.x}, ${tile.y}) ${TERRAIN_NAMES[state.grid[tile.idx]]}`
                + ` / ${CLIMATE_NAMES[state.climateGrid[tile.idx]]}`
                + ` / 標高 ${state.elevationGrid[tile.idx].toFixed(2)}`
                + (owner ? ` / ${owner.nameAuto ? formalName(owner) : owner.name}` : '');
        }
        if (panning) {
            panX = e.clientX - panning.x;
            panY = e.clientY - panning.y;
            draw();
            return;
        }
        if (!painting || !tile) return;
        // 速いドラッグでも線が切れないよう補間する
        const steps = Math.max(Math.abs(tile.x - lastTile.x), Math.abs(tile.y - lastTile.y), 1);
        for (let i = 1; i <= steps; i++) {
            const x = Math.round(lastTile.x + (tile.x - lastTile.x) * i / steps);
            const y = Math.round(lastTile.y + (tile.y - lastTile.y) * i / steps);
            paintAt({ x, y, idx: y * state.width + x }, paintButton === 2);
        }
        lastTile = tile;
    });
    const stopPointer = () => {
        if (painting) refreshNationList();
        painting = false;
        panning = null;
    };
    canvas.addEventListener('pointerup', stopPointer);
    canvas.addEventListener('pointercancel', stopPointer);
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        const old = baseScale() * zoom;
        zoom = clamp(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 0.4, 24);
        const next = baseScale() * zoom;
        panX = mx - (mx - panX) * next / old;
        panY = my - (my - panY) * next / old;
        draw();
    }, { passive: false });

    $('tools').addEventListener('click', e => {
        const btn = e.target.closest('[data-tool]');
        if (!btn) return;
        tool = btn.dataset.tool;
        document.querySelectorAll('#tools button').forEach(b =>
            b.classList.toggle('is-active', b === btn));
    });
    $('view-modes').addEventListener('click', e => {
        const btn = e.target.closest('[data-view]');
        if (!btn) return;
        viewMode = btn.dataset.view;
        document.querySelectorAll('#view-modes button').forEach(b =>
            b.classList.toggle('is-active', b === btn));
        draw();
    });
    $('brush-size').addEventListener('input', e => {
        $('brush-size-label').textContent = e.target.value;
    });
    $('brush-elevation-value').addEventListener('input', e => {
        $('elevation-label').textContent = Number(e.target.value).toFixed(2);
    });
    $('sea-level').addEventListener('input', e => {
        $('sea-level-label').textContent = Number(e.target.value).toFixed(2);
    });

    $('world-size').addEventListener('change', e => {
        if (!confirm('マップサイズを変えると現在の世界は消えます。続けますか？')) {
            e.target.value = String(state.width);
            return;
        }
        state = blankState(int(e.target.value, 128));
        randomContinent(state, num($('sea-level').value, 0.62), Math.random);
        selectedNationId = -1; selectedAllianceId = -1;
        zoom = 1; panX = 0; panY = 0;
        refreshAll();
    });
    const bindWorld = (id, key, parse) => $(id).addEventListener('change', e => {
        state[key] = parse(e.target);
        refreshValidation();
    });
    bindWorld('world-year', 'year', el => int(el.value, 0));
    bindWorld('world-scenario', 'scenario', el => el.value);
    bindWorld('world-tension', 'worldTension', el => clamp(num(el.value, 0), 0, 100));
    bindWorld('world-democracy', 'isDemocracyAwakened', el => el.checked);
    bindWorld('world-socialism', 'isSocialismSprouted', el => el.checked);

    $('btn-random-world').addEventListener('click', () => {
        if (state.nations.length && !confirm('現在の国と領土は消えます。続けますか？')) return;
        randomContinent(state, num($('sea-level').value, 0.62), Math.random);
        selectedNationId = -1; selectedAllianceId = -1;
        refreshAll();
    });
    $('btn-clear-world').addEventListener('click', () => {
        if (!confirm('地形・国・領土をすべて消しますか？')) return;
        const size = state.width;
        state = blankState(size);
        selectedNationId = -1; selectedAllianceId = -1;
        refreshAll();
    });
    $('btn-auto-terrain').addEventListener('click', () => {
        generateTerrainFeatures(state, Math.random);
        draw(); refreshValidation();
    });
    $('btn-auto-climate').addEventListener('click', () => {
        generateClimate(state, Math.random);
        draw();
    });

    $('btn-add-nation').addEventListener('click', () => { addNationAt(-1); draw(); });
    $('btn-delete-nation').addEventListener('click', () => {
        const n = selectedNation();
        if (!n) return;
        if (!confirm(`「${n.baseName}」を削除しますか？`)) return;
        state.ownerGrid = state.ownerGrid.map(o => (o === n.id ? -1 : o));
        state.nations = state.nations.filter(x => x.id !== n.id);
        state.nations.forEach(x => {
            if (x.masterId === n.id) x.masterId = -1;
            delete x.relations[n.id];
            x.atWarWith = (x.atWarWith || []).filter(id => id !== n.id);
        });
        selectedNationId = -1;
        refreshAll();
    });
    $('btn-auto-nations').addEventListener('click', () => {
        const count = divideTerritory(state);
        if (!count) { alert('首都が置かれた国がありません。「国を置く」で首都を配置してください。'); return; }
        refreshAll();
    });
    $('btn-auto-stats').addEventListener('click', () => {
        state.nations.forEach(n => autoStats(state, n, Math.random));
        refreshAll();
    });
    $('btn-auto-cities').addEventListener('click', () => {
        state.nations.forEach(n => autoCities(state, n, Math.random));
        refreshAll();
    });
    $('btn-clear-territory').addEventListener('click', () => {
        state.ownerGrid = state.ownerGrid.map(() => -1);
        refreshAll();
    });

    // 国家エディタの入力
    const nationField = (id, key, parse) => $(id).addEventListener('change', e => {
        const n = selectedNation();
        if (!n) return;
        n[key] = parse(e.target);
        refreshNationList(); draw();
    });
    nationField('n-baseName', 'baseName', el => el.value || '新国家');
    nationField('n-name', 'name', el => el.value);
    nationField('n-name-auto', 'nameAuto', el => el.checked);
    nationField('n-color', 'color', el => el.value);
    nationField('n-leader', 'leader', el => el.value || '-');
    nationField('n-religion', 'religion', el => el.value || '-');
    nationField('n-cultureType', 'cultureType', el => el.value);
    nationField('n-sysBroad', 'sysBroad', el => {
        const n = selectedNation();
        n.sysDetailed = POLITICAL_SYSTEMS.DETAILED[el.value][0];
        n.sovereign = POLITICAL_SYSTEMS.SOVEREIGN[el.value][0];
        return el.value;
    });
    nationField('n-sysDetailed', 'sysDetailed', el => el.value);
    nationField('n-sovereign', 'sovereign', el => el.value);
    nationField('n-stateStruct', 'stateStruct', el => el.value);
    nationField('n-ecoIdeology', 'ecoIdeology', el => el.value);
    ['pop', 'gdp', 'industry', 'stability', 'governance', 'soldiers',
        'soldierQuality', 'equipQuality', 'tanks', 'ships'].forEach(key => {
        nationField('n-' + key, key, el => Math.max(0, num(el.value, 0)));
    });
    nationField('n-tech', 'tech', el => int(el.value, 0));
    nationField('n-aiDoctrine', 'aiDoctrine', el => el.value);
    nationField('n-masterId', 'masterId', el => int(el.value, -1));
    nationField('n-allianceId', 'allianceId', el => int(el.value, -1));
    nationField('n-isIsolationist', 'isIsolationist', el => el.checked);
    nationField('n-isGrandEmpire', 'isGrandEmpire', el => el.checked);

    $('btn-apply-relation').addEventListener('click', () => {
        const n = selectedNation();
        const other = nationById(int($('rel-target').value, -1));
        if (!n || !other) return;
        const value = clamp(int($('rel-value').value, 0), -100, 100);
        n.relations[other.id] = value;
        other.relations[n.id] = value;
        const war = $('rel-war').checked;
        const setWar = (a, b) => {
            a.atWarWith = (a.atWarWith || []).filter(id => id !== b.id);
            if (war) a.atWarWith.push(b.id);
        };
        setWar(n, other); setWar(other, n);
        refreshRelationList();
    });

    $('btn-add-alliance').addEventListener('click', () => {
        const id = state.allianceIdCounter++;
        state.alliances.push({
            id, name: '同盟' + (id + 1),
            color: '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'),
            leaderId: -1
        });
        selectedAllianceId = id;
        refreshAllianceList();
        refreshNationEditor();
    });
    $('btn-delete-alliance').addEventListener('click', () => {
        if (selectedAllianceId === -1) return;
        state.nations.forEach(n => {
            if (n.allianceId === selectedAllianceId) n.allianceId = -1;
        });
        state.alliances = state.alliances.filter(a => a.id !== selectedAllianceId);
        selectedAllianceId = -1;
        refreshAll();
    });
    const allianceField = (id, key, parse) => $(id).addEventListener('change', e => {
        const a = state.alliances.find(x => x.id === selectedAllianceId);
        if (!a) return;
        a[key] = parse(e.target);
        refreshAllianceList();
        refreshNationEditor();
    });
    allianceField('a-name', 'name', el => el.value || '同盟');
    allianceField('a-color', 'color', el => el.value);
    allianceField('a-leaderId', 'leaderId', el => int(el.value, -1));

    $('btn-preset-ww1').addEventListener('click', () => {
        if (state.nations.length && !confirm('現在の世界をWW1前夜マップに置き換えますか？')) return;
        state = buildWW1();
        selectedNationId = state.nations.length ? state.nations[0].id : -1;
        selectedAllianceId = state.alliances.length ? state.alliances[0].id : -1;
        $('export-name').value = 'ww1-1914';
        zoom = 1; panX = 0; panY = 0;
        refreshAll();
    });

    $('btn-export').addEventListener('click', () => {
        const { errors, warnings } = validateState(state);
        if (errors.length) { alert('書き出せません:\n' + errors.join('\n')); return; }
        if (warnings.length && !confirm('注意点があります:\n' + warnings.join('\n') + '\n\nこのまま書き出しますか？')) return;
        const data = buildTerl(state);
        const blob = new Blob([JSON.stringify(data)], { type: 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = ($('export-name').value.trim() || 'terl_create_Y0') + '.terl';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    });
    $('import-file').addEventListener('change', e => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = ev => {
            try {
                const text = String(ev.target.result).replace(/^\uFEFF/, '');
                state = stateFromTerl(JSON.parse(text));
                selectedNationId = state.nations.length ? state.nations[0].id : -1;
                selectedAllianceId = state.alliances.length ? state.alliances[0].id : -1;
                zoom = 1; panX = 0; panY = 0;
                refreshAll();
            } catch (err) {
                alert('読み込みに失敗しました。\n' + (err && err.message ? err.message : ''));
            }
        };
        reader.readAsText(file);
        e.target.value = '';
    });

    window.addEventListener('resize', fitCanvas);
    refreshAll();
    fitCanvas();
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        blankState, newNation, formalName, generateTerrainFeatures, generateClimate,
        randomContinent, divideTerritory, tilesOf, autoStats, autoCities,
        buildTerl, validateState, stateFromTerl, buildWW1, mulberry32
    };
}
