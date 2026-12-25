if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js');
}

/**
 * 定数と設定
 */
const TILE_SIZE = 6; // 描画時の1タイルのピクセルサイズ
const COLORS = {
    WATER: '#1a2a3a',
    LAND: '#3c4d3c',
    MOUNTAIN: '#4a4a4a',
    RIVER: '#2980b9',
    MAJOR_RIVER: '#1f618d',
    SNOW: '#ecf0f1'
};
const RELIGIONS = ['太陽神教', '海霊信仰', '機械崇拝', '自然の秩序', '混沌', '虚無'];
const TECH_LEVELS = ['原始的', '農耕社会', '工業化', '現代的', '未来的'];
const KANJI_CHARS = ["龍", "鳳", "蒼", "天", "央", "日", "月", "星", "雲", "雷", "風", "火", "水", "土", "木", "金", "銀", "鉄", "皇", "王", "帝", "聖", "神", "魔", "霊", "幻", "夢", "愛", "恋", "哀", "愁", "喜", "楽", "怒", "憎", "善", "悪", "真", "偽", "正", "邪", "明", "暗", "白", "黒", "赤", "青", "黄", "緑", "紫", "紅", "碧", "朱", "玄", "旭", "暁", "曙", "霞", "霧", "嵐", "雪", "氷", "霜", "露", "雨", "空", "海", "洋", "湖", "河", "川", "山", "岳", "峰", "丘", "谷", "峡", "洞", "岩", "石", "砂", "泥", "土", "田", "畑", "森", "林", "樹", "草", "花", "葉", "根", "実", "種", "芽", "翼", "羽", "毛", "皮", "肉", "骨", "血", "心", "眼", "耳", "口", "手", "足", "身", "力", "知", "智", "信", "義", "礼", "仁", "徳", "道", "法", "理", "気", "術", "芸", "文", "武", "戦", "争", "兵", "軍", "国", "邦", "都", "京", "市", "町", "村", "里", "家", "宮", "殿", "城", "塞", "塔", "門", "橋", "道", "路", "港", "津", "浦", "浜", "岸", "島"];

// セーブデータやユーザー編集由来の文字列を innerHTML に入れる前に必ず通す。
// 国家名などは .terl ファイル経由で任意の文字列になり得るため、
// 表示側でエスケープしないと保存型XSSになる。
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// 色は style 属性や canvas に入るため、ゲーム内で生成される形式
// (#rgb / #rrggbb / #rrggbbaa / rgb() / rgba() / hsl() / hsla()) のみ許可する。
// それ以外 (url(...) や "} </style> 等の注入文字列) はデフォルト色に落とす。
function safeColor(value, fallback = '#888888') {
    if (typeof value !== 'string') return fallback;
    const color = value.trim();
    if (/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(color)) return color;
    if (/^hsla?\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?%\s*,\s*\d+(?:\.\d+)?%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(color)) return color;
    if (/^rgba?\(\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?\s*,\s*\d+(?:\.\d+)?(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(color)) return color;
    return fallback;
}

function toFiniteNumber(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
}

function toSafeString(value, fallback, maxLength = 200) {
    return typeof value === 'string' && value.length > 0
        ? value.slice(0, maxLength)
        : fallback;
}

// 履歴が際限なく増えてメモリ/セーブ容量を圧迫しないよう上限を設ける。
const HISTORY_LIMIT = 200;
const SUPPORT_HISTORY_LIMIT = 100;
function pushCappedHistory(history, entry, limit = HISTORY_LIMIT) {
    history.push(entry);
    if (history.length > limit) history.splice(0, history.length - limit);
}

function getNationSuffix(n) {
    if (n.isPuppet) {
        let masterName = "";
        if (n.masterId !== -1) {
            const master = nations.find(m => m.id === n.masterId);
            if (master) masterName = master.name;
        }
        if (masterName) {
            return { prefix: masterName + "領", suffix: "" };
        } else {
            return { prefix: "", suffix: "傀儡統治機構国" };
        }
    }
    
    if (n.isGrandEmpire) {
        return { prefix: "大", suffix: "帝国" };
    }

    let suffix = "国";
    // 体制語尾は国ごとに決定的に使い分ける（乱数だと改名のたびに揺れるためidで決める）。
    const variant = Math.abs(n.id || 0);
    if (n.sysDetailed && (n.sysDetailed.includes('君主') || n.sovereign === '君主')) {
        if (n.sysDetailed === '帝国' || variant % 7 === 0) suffix = "帝国";
        else if (n.sysDetailed === '公国') suffix = variant % 2 === 0 ? "大公国" : "公国";
        else suffix = ["王国", "王国", "王国", "大公国", "公国", "侯国"][variant % 6];
    } else if (n.sysDetailed && (n.sysDetailed.includes('軍事') || n.sovereign === '軍部')) {
        suffix = ["軍事政権", "軍政国", "軍部統治国"][variant % 3];
    } else if (n.sysDetailed && (n.sysDetailed.includes('神権') || n.sovereign === '宗教指導者')) {
        suffix = ["神聖国", "神権国", "聖座国", "神政国"][variant % 4];
    } else if (n.sysDetailed === '貴族寡頭制' || n.sovereign === '貴族議会') {
        suffix = "貴族共和国";
    } else if (n.sysDetailed === '部族連合制') {
        suffix = "部族連合";
    } else if (n.sysDetailed === '一党優位制') {
        suffix = "共和国";
    } else if (n.sysDetailed === '指導者崇拝体制') {
        suffix = "独裁国";
    } else if (n.sysBroad === '民主主義') {
        suffix = ["共和国", "共和国", "民主共和国", "自由共和国"][variant % 4];
        if (n.stateStruct === '連邦国家') suffix = variant % 3 === 0 ? "連邦" : "連邦共和国";
        if (n.stateStruct === '国家連合') suffix = variant % 2 === 0 ? "連合" : "国家連合";
        if (n.sysDetailed === '大統領制' && n.stateStruct === '連邦国家') suffix = "合衆国"; // Flavor override
    } else if (n.sysBroad === '全体主義') {
        if (n.ecoIdeology && (n.ecoIdeology.includes('計画') || n.ecoIdeology.includes('統制')))
            suffix = ["社会主義共和国", "人民共和国", "社会主義連邦", "人民民主共和国"][variant % 4];
        else suffix = ["独裁国", "専制国", "独裁政権"][variant % 3];
    } else if (n.sovereign === '独裁者') {
        suffix = "専制国";
    }
    
    // Special cases
    if (n.sysDetailed === "革命政府") suffix = "革命政府";
    if (n.sysDetailed === "臨時政府") suffix = "臨時政府";
    if (n.sysDetailed === "正統政府") suffix = "正統政府";
    if (n.sysDetailed === "暫定政府") suffix = "暫定政府";
    if (n.sysDetailed === "暫定統治機構") suffix = "暫定統治機構";

    if (n.sysBroad === '民主主義' && n.regimeNumber > 1) {
        suffix += "第" + n.regimeNumber + "政";
    }
    
    return { prefix: "", suffix: suffix };
}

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

// 詳細政体ごとの性格。安定・戦争・外交・経済・改革のしやすさが
// 政体名だけでなく実際の挙動にも表れるようにするための係数表。
// term は指導者の任期（年）。0 は世襲・終身で、交代は死去等による。
const REGIME_PROFILES = {
    '議院内閣制':     { gov: 62, drift: 0.55, war: 0.65, diplomacy: 1.15, economy: 1.08, repression: 0.15, reform: 0.90, succession: 0.10, term: 4 },
    '大統領制':       { gov: 58, drift: 0.45, war: 0.85, diplomacy: 1.00, economy: 1.05, repression: 0.20, reform: 0.75, succession: 0.25, term: 4 },
    '半大統領制':     { gov: 56, drift: 0.40, war: 0.90, diplomacy: 1.00, economy: 1.02, repression: 0.30, reform: 0.65, succession: 0.35, term: 5 },
    '二元代表制':     { gov: 55, drift: 0.42, war: 0.80, diplomacy: 1.05, economy: 1.00, repression: 0.25, reform: 0.70, succession: 0.30, term: 4 },
    '直接民主制':     { gov: 60, drift: 0.50, war: 0.50, diplomacy: 1.10, economy: 0.98, repression: 0.05, reform: 1.00, succession: 0.05, term: 2 },
    '絶対君主制':     { gov: 48, drift: 0.25, war: 1.15, diplomacy: 0.85, economy: 0.92, repression: 0.75, reform: 0.25, succession: 0.80, term: 0 },
    '立憲君主制':     { gov: 60, drift: 0.55, war: 0.70, diplomacy: 1.10, economy: 1.05, repression: 0.30, reform: 0.80, succession: 0.35, term: 0 },
    '軍事評議会制':   { gov: 52, drift: 0.10, war: 1.35, diplomacy: 0.70, economy: 0.90, repression: 0.85, reform: 0.20, succession: 0.70, term: 6 },
    '選挙君主制':     { gov: 50, drift: 0.30, war: 1.00, diplomacy: 0.90, economy: 0.95, repression: 0.55, reform: 0.45, succession: 0.90, term: 0 },
    '個人独裁制':     { gov: 45, drift: 0.05, war: 1.25, diplomacy: 0.65, economy: 0.88, repression: 0.95, reform: 0.10, succession: 1.00, term: 0 },
    '貴族寡頭制':     { gov: 50, drift: 0.30, war: 0.90, diplomacy: 0.90, economy: 0.94, repression: 0.60, reform: 0.40, succession: 0.50, term: 8 },
    '部族連合制':     { gov: 42, drift: 0.20, war: 0.95, diplomacy: 0.80, economy: 0.85, repression: 0.45, reform: 0.35, succession: 0.75, term: 6 },
    '一党優位制':     { gov: 55, drift: 0.35, war: 0.95, diplomacy: 0.85, economy: 1.00, repression: 0.70, reform: 0.35, succession: 0.55, term: 5 },
    '一党独裁制':     { gov: 62, drift: 0.20, war: 1.10, diplomacy: 0.75, economy: 0.92, repression: 1.00, reform: 0.15, succession: 0.80, term: 0 },
    '神権政治':       { gov: 55, drift: 0.30, war: 1.05, diplomacy: 0.70, economy: 0.88, repression: 0.90, reform: 0.10, succession: 0.60, term: 0 },
    '前衛党独裁':     { gov: 66, drift: 0.25, war: 1.15, diplomacy: 0.70, economy: 0.90, repression: 1.00, reform: 0.10, succession: 0.85, term: 0 },
    '軍事独裁制':     { gov: 54, drift: 0.05, war: 1.45, diplomacy: 0.60, economy: 0.86, repression: 1.00, reform: 0.05, succession: 0.90, term: 0 },
    '指導者崇拝体制': { gov: 50, drift: 0.10, war: 1.30, diplomacy: 0.55, economy: 0.84, repression: 1.00, reform: 0.05, succession: 1.00, term: 0 },
    '革命政府':       { gov: 40, drift: -0.20, war: 1.20, diplomacy: 0.70, economy: 0.80, repression: 0.80, reform: 0.60, succession: 0.80, term: 3 },
    '臨時政府':       { gov: 45, drift: 0.00, war: 0.80, diplomacy: 0.90, economy: 0.88, repression: 0.40, reform: 0.90, succession: 0.50, term: 2 },
    '正統政府':       { gov: 42, drift: -0.10, war: 1.10, diplomacy: 0.75, economy: 0.82, repression: 0.70, reform: 0.30, succession: 0.80, term: 3 },
    '暫定政府':       { gov: 43, drift: -0.05, war: 0.90, diplomacy: 0.85, economy: 0.85, repression: 0.50, reform: 0.80, succession: 0.60, term: 2 },
    '暫定統治機構':   { gov: 44, drift: -0.05, war: 0.85, diplomacy: 0.85, economy: 0.86, repression: 0.55, reform: 0.70, succession: 0.60, term: 2 }
};
// 指導者の性格。パラノイア（神の介入）と同じく指導者交代まで続く一時状態で、
// 交代のたびに一定確率で自然発生する。効果は開戦・改革・統治の各判定に接続する。
const LEADER_TRAITS = {
    WARLIKE:  { label: '好戦的', warThreshold: 8, ambitionMul: 1.8, relationDrift: -2 },
    REFORMER: { label: '改革派', reformMul: 2.2, legitimacyDrift: 0.25 },
    CAPABLE:  { label: '有能', governanceBonus: 6, stabilityDrift: 0.25, economyMul: 1.06 }
};
function rollLeaderTrait(n) {
    // 軍部・改革派が強い国ほど、それに沿った性格が出やすい。
    const f = n.factions || {};
    const weights = [
        ['WARLIKE', 0.10 + Math.max(0, (f.military ?? 25) - 25) * 0.004],
        ['REFORMER', 0.10 + Math.max(0, (f.reform ?? 25) - 25) * 0.004],
        ['CAPABLE', 0.12]
    ];
    let roll = Math.random();
    for (const [key, w] of weights) {
        if (roll < w) return key;
        roll -= w;
    }
    return null;
}
function leaderTraitOf(n) {
    return (n && LEADER_TRAITS[n.leaderTrait]) || null;
}

// 国家性格ベクトル。各軸 -1..1。政体・ドクトリンから初期値を引き、
// 派閥と歴史（戦争・平和・繁栄）でゆっくり漂う。開戦効用・対象選定・
// 同盟閾値・予算配分・傀儡圧力に接続する。
const PERSONALITY_AXES = ['expansion', 'commerce', 'military', 'reform', 'risk'];
function defaultPersonality(n) {
    const jitter = () => (Math.random() - 0.5) * 0.7;
    const base = { expansion: 0, commerce: 0, military: 0, reform: 0, risk: 0 };
    if (n.aiDoctrine === 'AGGRESSIVE' || n.isGrandEmpire) {
        base.expansion += 0.55; base.military += 0.5; base.risk += 0.35; base.commerce -= 0.2;
    } else if (n.aiDoctrine === 'DIPLOMATIC') {
        base.commerce += 0.5; base.reform += 0.35; base.expansion -= 0.3; base.risk -= 0.25;
    }
    if (n.sysBroad === '民主主義') { base.reform += 0.35; base.commerce += 0.2; }
    if (n.sysBroad === '全体主義') { base.military += 0.3; base.reform -= 0.4; }
    for (const axis of PERSONALITY_AXES) base[axis] = clamp(base[axis] + jitter(), -1, 1);
    return base;
}
function normalizePersonality(value, n) {
    const base = defaultPersonality(n);
    const out = {};
    for (const axis of PERSONALITY_AXES) {
        out[axis] = (value && Number.isFinite(value[axis]))
            ? clamp(value[axis], -1, 1) : base[axis];
    }
    return out;
}
function personalityOf(n) {
    if (!n) return { expansion: 0, commerce: 0, military: 0, reform: 0, risk: 0 };
    if (!n.personality) n.personality = normalizePersonality(null, n);
    return n.personality;
}
// 性格の年次ドリフト。派閥と直近の状態へ少しずつ寄る。
function driftPersonality(n) {
    const pers = personalityOf(n);
    const f = n.factions || {};
    const targets = {
        expansion: (n.aiDoctrine === 'AGGRESSIVE' ? 0.45 : n.aiDoctrine === 'DIPLOMATIC' ? -0.3 : 0)
            + ((f.military ?? 25) - 25) * 0.012,
        commerce: (n.aiDoctrine === 'DIPLOMATIC' ? 0.45 : 0) + (n.sysBroad === '民主主義' ? 0.2 : 0),
        military: ((f.military ?? 25) - 25) * 0.02 + (n.atWarWith.length > 0 ? 0.25 : -0.05),
        reform: ((f.reform ?? 25) - 25) * 0.02 + (n.sysBroad === '民主主義' ? 0.3 : -0.1),
        risk: (n.stability > 70 ? 0.15 : -0.2) + (leaderTraitOf(n)?.ambitionMul ? 0.3 : 0)
    };
    for (const axis of PERSONALITY_AXES) {
        pers[axis] = clamp(pers[axis] + (clamp(targets[axis], -1, 1) - pers[axis]) * 0.03
            + (Math.random() - 0.5) * 0.01, -1, 1);
    }
}

// 予算配分。産業/軍事/福祉/研究の4分野で合計1。数年ごとに
// ドクトリン・派閥・脅威・安定度・性格から決め直し、トレードオフを持つ。
const BUDGET_FIELDS = ['industry', 'military', 'welfare', 'research'];
function normalizeBudgetAllocation(value) {
    const base = { industry: 0.3, military: 0.25, welfare: 0.25, research: 0.2 };
    const out = {};
    let total = 0;
    for (const field of BUDGET_FIELDS) {
        out[field] = (value && Number.isFinite(value[field]))
            ? Math.max(0.03, value[field]) : base[field];
        total += out[field];
    }
    for (const field of BUDGET_FIELDS) out[field] /= total;
    return out;
}
function decideBudgetAllocation(n) {
    const pers = personalityOf(n);
    const f = n.factions || {};
    const atWar = n.atWarWith.length > 0;
    // 脅威: 交戦中か、隣接する格上国がいるほど軍事へ寄せる。
    let threat = atWar ? 1 : 0;
    if (!atWar) {
        const own = getNationPowerScore(n);
        const strongerNeighbor = nations.some(other =>
            !other.isDead && other.id !== n.id && !n.allies.includes(other.id)
            && isNeighbor(n, other) && getNationPowerScore(other) > own * 1.3);
        if (strongerNeighbor) threat = 0.6;
    }
    const maxTech = Math.max(0, ...nations.filter(o => !o.isDead).map(o => o.tech || 0));
    const techLag = Math.max(0, maxTech - (n.tech || 0));
    const weights = {
        industry: 1 + pers.commerce * 0.5 + (n.industry < 50 ? 0.45 : 0),
        military: 0.75 + threat * 1.1 + pers.military * 0.55 + pers.expansion * 0.3
            + ((f.military ?? 25) - 25) * 0.015,
        welfare: 0.8 + (n.stability < 55 ? 0.8 : 0) + ((f.populace ?? 25) - 25) * 0.02
            + (n.regimeSupport < 45 ? 0.4 : 0),
        research: 0.7 + techLag * 0.55 + pers.reform * 0.3 + (n.tech >= 2 ? 0.2 : 0)
    };
    for (const field of BUDGET_FIELDS) weights[field] = Math.max(0.15, weights[field]);
    n.budgetAllocation = normalizeBudgetAllocation(weights);
    n.budgetReviewYear = year;
    return n.budgetAllocation;
}
function budgetOf(n) {
    if (!n.budgetAllocation) n.budgetAllocation = normalizeBudgetAllocation(null);
    if (year - (n.budgetReviewYear || 0) >= 5) decideBudgetAllocation(n);
    return n.budgetAllocation;
}

const REGIME_FALLBACK = {
    '民主主義': REGIME_PROFILES['議院内閣制'],
    '権威主義': REGIME_PROFILES['絶対君主制'],
    '全体主義': REGIME_PROFILES['一党独裁制']
};
function getRegimeProfile(n) {
    return REGIME_PROFILES[n && n.sysDetailed] || REGIME_FALLBACK[n && n.sysBroad] || REGIME_PROFILES['絶対君主制'];
}
function defaultFactions(n) {
    // 国内派閥の影響力（合計100）。改革派・保守派・軍部・民衆。
    if (n.sysBroad === '民主主義') return { reform: 35, conservative: 30, military: 10, populace: 25 };
    if (n.sysBroad === '全体主義') return { reform: 8, conservative: 37, military: 30, populace: 25 };
    if ((n.sysDetailed || '').includes('軍事')) return { reform: 10, conservative: 25, military: 45, populace: 20 };
    if ((n.sysDetailed || '').includes('君主')) return { reform: 15, conservative: 45, military: 20, populace: 20 };
    return { reform: 18, conservative: 34, military: 23, populace: 25 };
}
function normalizeFactions(value, n) {
    const base = defaultFactions(n);
    const f = {};
    let total = 0;
    for (const key of ['reform', 'conservative', 'military', 'populace']) {
        const v = value && Number.isFinite(value[key]) ? Math.max(0, value[key]) : base[key];
        f[key] = v; total += v;
    }
    if (total <= 0) return base;
    for (const key of Object.keys(f)) f[key] = f[key] / total * 100;
    return f;
}
// 旧セーブ・新規建国のどちらでも政治状態が揃うようにする。
// 未知の詳細政体は大枠の代表政体へ写像する（革命政府・臨時政府は維持）。
function ensurePoliticalState(n) {
    if (!REGIME_PROFILES[n.sysDetailed]) {
        n.sysDetailed = n.sysBroad === '民主主義' ? '議院内閣制'
            : n.sysBroad === '全体主義' ? '一党独裁制' : '絶対君主制';
        n.govType = n.sysDetailed;
    }
    const profile = getRegimeProfile(n);
    if (!Number.isFinite(n.legitimacy)) n.legitimacy = 45 + profile.gov * 0.4;
    n.legitimacy = clamp(n.legitimacy, 0, 100);
    if (!Number.isFinite(n.regimeSupport)) n.regimeSupport = 40 + profile.gov * 0.3;
    n.regimeSupport = clamp(n.regimeSupport, 0, 100);
    if (!Number.isFinite(n.regimeSince) || n.regimeSince <= 0) n.regimeSince = year;
    if (!Number.isFinite(n.leaderSince) || n.leaderSince <= 0) {
        const span = profile.term > 0 ? profile.term : 25;
        n.leaderSince = year - Math.floor(Math.random() * span);
    }
    if (!Number.isFinite(n.dynastyGeneration)) n.dynastyGeneration = 1;
    // 神の介入「指導者をパラノイアに」の状態。指導者交代まで続く。旧セーブではオフ。
    if (typeof n.leaderParanoia !== 'boolean') n.leaderParanoia = false;
    // 指導者の性格（好戦的・改革派・有能）。交代時に抽選され、旧セーブでは無し。
    if (!LEADER_TRAITS[n.leaderTrait]) n.leaderTrait = null;
    // 国家性格ベクトル（政体とは別に生成され、歴史でゆっくり変化する）。
    n.personality = normalizePersonality(n.personality, n);
    // 予算配分（産業/軍事/福祉/研究）と研究ポイント。旧セーブでは既定配分。
    n.budgetAllocation = normalizeBudgetAllocation(n.budgetAllocation);
    if (!Number.isFinite(n.budgetReviewYear)) n.budgetReviewYear = 0;
    if (!Number.isFinite(n.researchPoints)) n.researchPoints = 0;
    // 傀儡の自治度・不満。旧セーブの傀儡は中程度から始める。
    if (!Number.isFinite(n.puppetAutonomy)) n.puppetAutonomy = 30;
    n.puppetAutonomy = clamp(n.puppetAutonomy, 0, 100);
    if (!Number.isFinite(n.puppetDiscontent)) n.puppetDiscontent = 25;
    n.puppetDiscontent = clamp(n.puppetDiscontent, 0, 100);
    if (!n.warStartTiles || typeof n.warStartTiles !== 'object') n.warStartTiles = {};
    n.factions = normalizeFactions(n.factions, n);
    return n;
}
// 政体遷移の共通処理。名前・派閥・正統性・外交方針を一括で揃える。
function applyRegimeChange(n, broad, detailed, sovereign, options = {}) {
    const oldName = n.name;
    const oldGov = n.sysDetailed;
    const inheritedBaseName = n.baseName;
    n.sysBroad = broad;
    n.sysDetailed = detailed;
    n.sovereign = sovereign;
    n.govType = detailed;
    n.regimeSince = year;
    n.leaderSince = year;
    n.leaderParanoia = false; // 政体遷移＝指導者交代としてパラノイアは解ける
    n.leaderTrait = rollLeaderTrait(n); // 新指導者の性格を抽選する
    if (options.ecoIdeology) n.ecoIdeology = options.ecoIdeology;
    if (Number.isFinite(options.stabilityDelta)) {
        n.stability = clamp(n.stability + options.stabilityDelta, 0, 100);
    }
    const profile = getRegimeProfile(n);
    n.legitimacy = clamp((Number.isFinite(n.legitimacy) ? n.legitimacy : 50)
        + (options.legitimacyDelta ?? -10) + profile.reform * 5, 0, 100);
    n.regimeSupport = clamp(35 + profile.gov * 0.35 + (options.supportDelta ?? 0), 0, 100);
    n.factions = normalizeFactions(options.factions || defaultFactions(n), n);
    if (broad === '民主主義' && (!n.parties || n.parties.length === 0) && typeof n.generateParties === 'function') {
        n.generateParties();
    }
    n.aiDoctrine = n.isGrandEmpire ? 'AGGRESSIVE'
        : (broad === '民主主義' || detailed === '立憲君主制' ? 'DIPLOMATIC'
            : (detailed.includes('軍事') || sovereign === '軍部' ? 'AGGRESSIVE' : 'BALANCED'));
    if (isFixedProperNamesEnabled && inheritedBaseName) n.baseName = inheritedBaseName;
    n.updateName();
    return { oldName, oldGov };
}
// 外交関係のある国の中で、指定した大枠が占める割合（思想の伝播用）。
function regimeExposureShare(n, broad) {
    let total = 0, match = 0;
    for (const other of nations) {
        if (other.isDead || other.id === n.id) continue;
        if (n.relations && n.relations[other.id] === undefined && !n.allies.includes(other.id)) continue;
        total++;
        if (other.sysBroad === broad) match++;
    }
    return total > 0 ? match / total : 0;
}

// 国家ごとに生成される、整合性付きの政策ツリー。
// 完全なランダム列ではなく「国家特性に合うテーマ」→「前提を満たす分岐」→「効果」の順で作る。
const POLICY_TREE_THEMES = [
    { id: 'industry', name: '産業化計画', icon: '🏭', tags: ['industry'], bias: n => n.tech >= 2 || n.industry < 35,
      options: [
        { title: '国家主導の重工業化', desc: '政府が工場と軍需産業へ集中投資する。', tags: ['authoritarian', 'industry'], effects: { industry: 10, gdp: 35, stability: -3, soldiers: 0.05 }, next: '軍需国家への道' },
        { title: '外国資本の導入', desc: '貿易と投資を解禁し、海外技術を取り込む。', tags: ['democratic', 'trade'], effects: { industry: 7, gdp: 55, stability: 2, foreignInfluence: 8 }, next: '開放経済の定着' },
        { title: '協同組合型の工業化', desc: '労働者と地方自治体に生産設備を分配する。', tags: ['social'], effects: { industry: 5, gdp: 25, stability: 5, governance: 4 }, next: '社会的分配の拡大' }
      ] },
    { id: 'military', name: '安全保障方針', icon: '⚔️', tags: ['military'], bias: n => n.soldiers > n.pop * 0.12 || n.aiDoctrine === 'AGGRESSIVE',
      options: [
        { title: '国境要塞線の建設', desc: '防衛を優先し、軍を国境へ展開する。', tags: ['defensive'], effects: { soldiers: 0.08, stability: 4, gdp: -15 }, next: '要塞国家の成立' },
        { title: '機動軍 doctrine', desc: '少数精鋭の軍で周辺の勢力均衡を崩す。', tags: ['aggressive'], effects: { soldiers: 0.12, stability: -4, gdp: 10, relations: -6 }, next: '勢力圏の拡大' },
        { title: '集団安全保障条約', desc: '周辺国と条約を結び、単独戦争を避ける。', tags: ['diplomatic'], effects: { stability: 6, governance: 3, relations: 10 }, next: '地域秩序の形成' }
      ] },
    { id: 'society', name: '社会統合政策', icon: '🏛️', tags: ['society'], bias: n => n.stability < 70 || n.unrest > 10,
      options: [
        { title: '国民統合運動', desc: '教育と徴兵を通じて共通の国民意識を育てる。', tags: ['authoritarian'], effects: { stability: 8, governance: 5, unrest: -8 }, next: '統合された国民国家' },
        { title: '自治権の拡大', desc: '地方と少数派へ権限を移譲し、反発を抑える。', tags: ['democratic'], effects: { stability: 5, governance: 8, unrest: -12, gdp: -8 }, next: '連邦的妥協' },
        { title: '福祉国家構想', desc: '生活保障を整備し、体制への支持を買い戻す。', tags: ['social'], effects: { stability: 10, gdp: -20, pop: 180, governance: 3 }, next: '再分配の制度化' }
      ] },
    { id: 'diplomacy', name: '対外戦略', icon: '🌐', tags: ['diplomacy'], bias: n => Object.keys(n.relations || {}).length > 0,
      options: [
        { title: '交易圏の形成', desc: '友好国との貿易を優先し、経済圏を作る。', tags: ['diplomatic', 'trade'], effects: { gdp: 45, stability: 3, relations: 12 }, next: '繁栄する交易圏' },
        { title: '勢力圏の宣言', desc: '周辺国に保護を求め、影響力を拡張する。', tags: ['aggressive'], effects: { gdp: 20, soldiers: 0.04, relations: -10 }, next: '緊張した勢力圏' },
        { title: '武装中立', desc: '他国の争いから距離を置き、自国防衛を固める。', tags: ['defensive'], effects: { stability: 7, soldiers: 0.05, relations: 3 }, next: '孤立した安定' }
      ] },
    { id: 'innovation', name: '技術革新計画', icon: '🔬', tags: ['industry'], bias: n => n.tech >= 2 || n.industry >= 25,
      options: [
        { title: '研究開発への集中投資', desc: '大学・研究所を整備し、長期的な生産性を高める。', tags: ['industry', 'social'], effects: { industry: 8, gdp: 40, governance: 2 }, next: '知識集約型経済' },
        { title: '国産技術の標準化', desc: '国内企業の規格をそろえ、調達と量産の効率を上げる。', tags: ['industry', 'authoritarian'], effects: { industry: 12, gdp: 25, stability: 1 }, next: '国産標準の確立' },
        { title: '技術交流の自由化', desc: '国境を越えた知識交流を促し、技術導入を加速する。', tags: ['democratic', 'trade'], effects: { industry: 5, gdp: 60, foreignInfluence: 5 }, next: '開かれた技術圏' }
      ] },
    { id: 'governance', name: '統治基盤改革', icon: '⚖️', tags: ['society'], bias: n => n.governance < 75 || n.stability < 65,
      options: [
        { title: '行政のデジタル化', desc: '行政手続きを効率化し、政策の実行力を高める。', tags: ['industry', 'democratic'], effects: { governance: 10, gdp: 30 }, next: '効率的な行政' },
        { title: '地方分権の制度化', desc: '地域の判断力を高め、中央への負担を分散する。', tags: ['democratic'], effects: { governance: 8, stability: 6, gdp: 10 }, next: '分権型国家' },
        { title: '危機管理機構の整備', desc: '非常時の指揮系統を整理し、国家の安定性を守る。', tags: ['authoritarian', 'defensive'], effects: { governance: 6, stability: 8, soldiers: 0.03 }, next: '強靭な統治機構' }
      ] },
    { id: 'insourcing', name: '内製化改善', icon: '🛠️',
      options: [
        { title: '基幹部品の国産化', desc: '重要部材の国内生産を増やし、外部依存を減らす。', tags: ['insourcing', 'industry'], effects: { industry: 10, gdp: 25, stability: 2 }, next: '自立した供給網' },
        { title: '人材育成の内製化', desc: '教育・訓練を強化し、国内で技術と技能を継承する。', tags: ['insourcing', 'social'], effects: { industry: 6, gdp: 35, governance: 5, stability: 3 }, next: '持続的な技能基盤' },
        { title: '生産工程の標準化', desc: '品質管理と工程改善を繰り返し、国内生産の効率を高める。', tags: ['insourcing', 'industry', 'authoritarian'], effects: { industry: 8, gdp: 45, governance: 3 }, next: '改善される内製体制' }
      ] }
];

function policyCompatibility(n, option, stable = false) {
    let score = 0;
    // 効果の効用: 現在不足しているものほど、埋める効果を高く評価する。
    // 安定が崩れている国は安定効果を、産業が弱い国は産業効果を優先し、
    // GDPが小さい国ほどGDP効果の相対価値を大きく見る。負の効果は
    // 不足が深刻な項目ほど重く罰する。
    const eff = option.effects || {};
    const need = (value, target) => clamp((target - value) / target, 0, 1);
    if (eff.stability) score += eff.stability * (0.25 + need(n.stability ?? 50, 80) * 1.1);
    if (eff.industry) score += eff.industry * (0.2 + need(n.industry ?? 0, 90) * 0.8);
    if (eff.governance) score += eff.governance * (0.2 + need(n.governance ?? 50, 85) * 0.8);
    if (eff.gdp) score += eff.gdp * (0.012 + 900 / Math.max(300, (n.gdp ?? 0) + 900) * 0.05);
    if (eff.unrest) score += -eff.unrest * (0.1 + clamp((n.unrest ?? 0) / 100, 0, 1) * 0.6);
    if (eff.soldiers) {
        const soldierRatio = (n.soldiers ?? 0) / Math.max(1, n.pop ?? 1);
        const atWar = (n.atWarWith || []).length > 0;
        score += eff.soldiers * 100 * (atWar ? 0.55 : 0.12) * (soldierRatio < 0.05 ? 1.4 : 0.5);
    }
    if (eff.relations) score += eff.relations * ((n.atWarWith || []).length > 0 ? 0.3 : 0.12);
    if (option.tags.includes('democratic') && n.sysBroad === '民主主義') score += 5;
    if (option.tags.includes('authoritarian') && n.sysBroad !== '民主主義') score += 4;
    if (option.tags.includes('social') && (n.isSocialist?.() || n.ecoIdeology?.includes('計画') || n.ecoIdeology?.includes('協同'))) score += 5;
    if (option.tags.includes('aggressive') && n.aiDoctrine === 'AGGRESSIVE') score += 5;
    if (option.tags.includes('diplomatic') && n.aiDoctrine === 'DIPLOMATIC') score += 4;
    if (option.tags.includes('defensive') && (n.isIsolationist || n.aiDoctrine === 'BALANCED')) score += 3;
    if (n.stability < 40 && option.tags.includes('defensive')) score += 3;
    if (option.tags.includes('insourcing')) {
        if (n.industry < 60 && option.effects?.industry) score += option.effects.industry * 0.25;
        if (n.governance < 60 && option.effects?.governance) score += option.effects.governance * 0.35;
        if (n.stability < 60 && option.effects?.stability) score += option.effects.stability * 0.35;
    }
    return score + (stable ? 0 : Math.random() * 3);
}

function generatePolicyTree(n) {
    const candidates = POLICY_TREE_THEMES.filter(theme => !theme.bias || theme.bias(n));
    const pool = candidates.length >= 3 ? candidates : POLICY_TREE_THEMES;
    // 一度に3段階で終わらず、通常政策を5段階進めた後、内製化改善へ接続する。
    const insourcingTheme = POLICY_TREE_THEMES.find(theme => theme.id === 'insourcing');
    const preferredThemes = [...pool].filter(theme => theme.id !== 'insourcing');
    const fallbackThemes = POLICY_TREE_THEMES.filter(theme => theme.id !== 'insourcing' && !preferredThemes.includes(theme));
    const regularThemes = [...preferredThemes, ...fallbackThemes]
        .sort(() => Math.random() - 0.5).slice(0, 5);
    const themes = [...regularThemes, insourcingTheme];
    const nodes = [{ id: 'root', title: '国家の進路を定める', desc: '情勢と国家特性をもとに、次の政策を選択する。', theme: 'root', choices: [], completed: true }];
    themes.forEach((theme, phase) => {
        const choices = theme.options.map((option, index) => ({
            id: `p${phase}_${index}`, title: option.title, desc: option.desc, next: option.next,
            effects: option.effects, tags: option.tags, theme: theme.name, icon: theme.icon,
            requires: phase === 0 ? [] : [`p${phase - 1}`]
        }));
        nodes[phase === 0 ? 0 : nodes.length - 1].choices = choices;
        if (phase < themes.length - 1) nodes.push({ id: `p${phase}`, title: `${theme.name}の次段階`, desc: '前段階の結果を受け、次の歴史的選択を待っている。', theme: theme.name, choices: [], completed: false });
    });
    const repeatNodeId = 'insourcing_repeat';
    nodes.push({
        id: repeatNodeId, title: '内製化改善サイクル', desc: '現在の状況に最適な改善策を選び、サイクルを繰り返す。',
        theme: insourcingTheme.name, repeat: true,
        choices: insourcingTheme.options.map((option, index) => ({
            id: `insourcing_repeat_${index}`, title: option.title, desc: option.desc, next: option.next,
            effects: option.effects, tags: option.tags, theme: insourcingTheme.name, icon: insourcingTheme.icon
        }))
    });
    return {
        version: 2, seed: Math.floor(Math.random() * 1e9), themes: themes.map(t => t.id), nodes,
        repeatNodeId,
        currentNodeId: 'root', completed: [], activeTitle: '初期方針', nextDecisionYear: year + 8 + Math.floor(Math.random() * 8),
        branchHistory: []
    };
}

function applyPolicyEffects(n, effects) {
    if (effects.gdp) n.gdp = Math.max(1, n.gdp + effects.gdp);
    if (effects.industry) n.industry = Math.max(0, n.industry + effects.industry);
    if (effects.stability) n.stability = clamp(n.stability + effects.stability, 0, 100);
    if (effects.governance) n.governance = clamp(n.governance + effects.governance, 0, 100);
    if (effects.unrest) n.unrest = Math.max(0, n.unrest + effects.unrest);
    if (effects.pop) n.pop = Math.max(1, n.pop + effects.pop);
    if (effects.soldiers) n.soldiers = Math.max(0, Math.floor(n.soldiers * (1 + effects.soldiers)));
    if (effects.relations) Object.keys(n.relations || {}).forEach(id => { n.relations[id] = clamp((n.relations[id] || 0) + effects.relations, -100, 100); });
}

function simulatePolicyTrees() {
    nations.forEach(n => {
        if (n.isDead || !n.policyTree || year < n.policyTree.nextDecisionYear) return;
        const current = n.policyTree.nodes.find(node => node.id === n.policyTree.currentNodeId);
        if (!current || !current.choices || current.choices.length === 0) { n.policyTree.nextDecisionYear = year + 20; return; }
        const scored = current.choices.map(choice => ({ choice, score: policyCompatibility(n, choice, current.repeat) })).sort((a, b) => b.score - a.score);
        const choice = scored[0].choice;
        applyPolicyEffects(n, choice.effects || {});
        if (!current.repeat) n.policyTree.completed.push(choice.id);
        pushCappedHistory(n.policyTree.branchHistory, { year, title: choice.title, theme: choice.theme }, SUPPORT_HISTORY_LIMIT);
        n.policyTree.activeTitle = choice.next;
        const next = n.policyTree.nodes.find(node => node.id === `p${n.policyTree.completed.length - 1}`);
        n.policyTree.currentNodeId = next ? next.id : (n.policyTree.repeatNodeId || choice.id);
        n.policyTree.nextDecisionYear = year + 8 + Math.floor(Math.random() * 10);
        n.addHistory(`政策ツリー: ${choice.title}`);
        if (n.id === selectedNationId) log(`${n.name}: 政策「${choice.title}」を採択しました。`, 'log-peace');
    });
}

function generatePoliticalSystem(currentTech) {
    // 1. Broad Framework (Weight by Tech)
    let broad;
    if (!isDemocracyAwakened || isDemocracyDefeated) {
        broad = Math.random() < 0.7 ? '権威主義' : '全体主義';
        if (isDemocracyDefeated && isDemocracyAwakened && Math.random() < 0.01) {
            broad = '民主主義';
        }
    } else if (currentTech < 2) { // Primitive/Agrarian -> mostly Authoritarian
        broad = Math.random() < 0.8 ? '権威主義' : (Math.random() < 0.5 ? '全体主義' : '民主主義');
    } else {
        broad = POLITICAL_SYSTEMS.BROAD[Math.floor(Math.random() * POLITICAL_SYSTEMS.BROAD.length)];
    }
    
    // 2. Detailed System
    let details = POLITICAL_SYSTEMS.DETAILED[broad];
    if (!isDemocracyAwakened && broad === '権威主義') {
        details = details.filter(d => d !== '立憲君主制');
    }
    if (!isSocialismSprouted && broad === '全体主義') {
        details = details.filter(d => d !== '前衛党独裁');
    }
    // 時代に合わない政体は出さない。部族・貴族は前近代、一党優位と
    // 指導者崇拝は近代以降、直接民主制は高度な統治技術が前提。
    if (currentTech >= 3) details = details.filter(d => d !== '部族連合制');
    if (currentTech >= 4) details = details.filter(d => d !== '貴族寡頭制');
    if (currentTech < 2) details = details.filter(d => d !== '一党優位制' && d !== '指導者崇拝体制');
    if (currentTech < 3) details = details.filter(d => d !== '直接民主制');
    const detailed = details[Math.floor(Math.random() * details.length)];
    
    // 3. Sovereign
    let sovereigns = POLITICAL_SYSTEMS.SOVEREIGN[broad];
    // Specific logic overrides
    if (detailed.includes('君主')) {
        sovereigns = ['君主'];
    } else if (detailed.includes('軍事')) {
        sovereigns = ['軍部', '独裁者'];
    } else if (detailed.includes('神権')) {
        sovereigns = ['宗教指導者', '神'];
    } else if (detailed === '貴族寡頭制') {
        sovereigns = ['貴族議会'];
    } else if (detailed === '部族連合制') {
        sovereigns = ['部族長会議'];
    } else if (detailed.includes('一党') || detailed.includes('前衛党')) {
        sovereigns = ['党'];
    } else if (detailed === '指導者崇拝体制' || detailed === '個人独裁制') {
        sovereigns = ['独裁者'];
    }
    const sovereign = sovereigns[Math.floor(Math.random() * sovereigns.length)];

    // 4. State Structure
    const structure = POLITICAL_SYSTEMS.STRUCTURE[Math.floor(Math.random() * POLITICAL_SYSTEMS.STRUCTURE.length)];

    // 5. Economic Ideology
    let possibleEcos = [...POLITICAL_SYSTEMS.ECONOMIC];
    // Filter based on era/tech
    if (currentTech < 2) {
        possibleEcos = ['重商主義', '農本主義', '統制経済'];
    } else {
        // Filter based on politics
        if (broad === '全体主義' || detailed.includes('計画') || detailed.includes('社会主義')) {
             possibleEcos = isSocialismSprouted ? ['計画経済', '統制経済'] : ['統制経済'];
        } else if (broad === '民主主義') {
             possibleEcos = ['自由放任主義', '社会的市場経済', '混合経済', '協同組合主義'];
        } else if (detailed.includes('絶対君主')) {
             possibleEcos = ['重商主義', '統制経済', '混合経済', '農本主義'];
        }
    }
    // Fallback if empty (shouldn't happen but safety)
    if (possibleEcos.length === 0) possibleEcos = POLITICAL_SYSTEMS.ECONOMIC;
    
    const eco = possibleEcos[Math.floor(Math.random() * possibleEcos.length)];

    return {
        sysBroad: broad,
        sysDetailed: detailed,
        sovereign: sovereign,
        stateStruct: structure,
        ecoIdeology: eco
    };
}

// グローバル変数
let canvas, ctx, width, height;
let currentScenario = 'BLITZKRIEG';
let activeScenario = 'BLITZKRIEG'; // Scenario used for generation (latched)
let grid = []; // 0:Water, 1:Land, 2:Mountain, 3:River, 4:Major River
let elevationGrid = []; // 0.0 - 1.0
let climateGrid = []; // 0:海洋, 1:熱帯, 2:乾燥, 3:温帯, 4:寒帯, 5:極地, 6:高山
let militaryGrid = []; // 0.0 - 1.0 (Troop density)
let ownerGrid = []; // ID of the nation owning this tile (-1 for none)
let nations = [];
let nationIdCounter = 0;
let isDrawing = true;
let isTerrainEditMode = false;
let isFillMode = false;
let currentBrush = 1; // 1:Land, 0:Water
let mapMode = 'political'; // political or terrain
let mapScale = 1.0;
let isPaused = true;
let simSpeed = 10;
let speedAccumulator = 0;
let frameCounter = 0;
let renderMode = 'standard';
let lightweightFrameCounter = 0;
let worldTension = 0;
let year = 1;
let animationFrame;
let selectedNationId = -1;
let continentMap = [];
let mapDirty = true;
let renderRevision = 0; // 描画スキップ判定用。表示に影響する変更で増やす
// 地形の世代番号。地形そのものが変わるのは編集・生成・ロードだけなので、
// そのときだけ増やし、大陸判定・本土島・陸地タイル数のキャッシュを無効化する。
// 所有権や同盟の変化（mapDirty）では地形は変わらないため、再計算しない。
let terrainRevision = 0;
let continentTerrainRevision = -1;
let homeIslandCache = new Map();
let homeIslandCacheRevision = -1;
function invalidateTerrainCaches() {
    terrainRevision++;
    homeIslandCache.clear();
    homeIslandCacheRevision = terrainRevision;
}
// 陸地タイル数のキャッシュ。地形世代が変わったときだけ数え直す。
let landTileCountCache = -1;
let landTileCountGrid = null;
let landTileCountRevision = -1;
function getLandTileCount() {
    if (landTileCountCache < 0 || landTileCountRevision !== terrainRevision
            || landTileCountGrid !== grid) {
        let count = 0;
        for (let i = 0; i < grid.length; i++) if (grid[i] !== 0) count++;
        landTileCountCache = count;
        landTileCountGrid = grid;
        landTileCountRevision = terrainRevision;
    }
    return landTileCountCache;
}
// 重心計算（最大連結成分のBFS）用の再利用スタンプ配列。
// 国家・同盟ごとにSetを確保する代わりに、世代番号で所属・訪問済みを表す。
let centroidMemberStamp = new Int32Array(0);
let centroidVisitedStamp = new Int32Array(0);
let centroidStampCounter = 0;
function nextCentroidStamp() {
    const size = width * height;
    if (centroidMemberStamp.length !== size) {
        centroidMemberStamp = new Int32Array(size);
        centroidVisitedStamp = new Int32Array(size);
        centroidStampCounter = 0;
    }
    if (++centroidStampCounter >= 2147483647) {
        centroidMemberStamp.fill(0);
        centroidVisitedStamp.fill(0);
        centroidStampCounter = 1;
    }
    return centroidStampCounter;
}
// 年次処理で集計した総人口。DOMへの反映はフレーム側で1回だけ行う。
let lastTotalPop = 0;
let hegemonId = -1;
let hegemonStatus = "";
let highTensionDuration = 0;
let isDemocracyAwakened = false;
let isSocialismSprouted = false;
let isDemocracyDefeated = false;
let isSocialismDefeated = false;
let hasHadDemocracy = false;
let hasHadSocialism = false;
let internationalAllianceId = -1;
let internationalVersion = 1;
let hasShownInternationalModal = false;
let alliedNationsId = -1;
let hasShownAlliedNationsModal = false;
let isSpecialAlliancesEnabled = false;
let isEventModalEnabled = false;
let isIslandDefenseEnabled = true;
let isIsolationismEnabled = true;
let isFixedProperNamesEnabled = false;
// 地図ラベル（国名・同盟名など）の文字の角度を、地図の回転に
// 追従させるか。既定はオフで、地図を回しても文字の向きは画面に
// 対してそのまま（領土の形に合わせた傾き visualAngle は残る）。
// オンでは文字も地図と一緒に回る。文字サイズの大小や略称切り替えは
// この設定によらず常に行う。
let isLabelCameraFollowEnabled = false;
let fixedProperNamePool = [];
// 固有名詞固定化で固定する名前が、どの土地の名前だったかの記録。
// 名前だけをプールしてランダムに再利用すると、継承度合いや土地との
// 結びつきを迂回して、全然違う場所の国の名前を名乗ってしまう。
// そのため名前ごとに元の首都・都市の位置を持ち、同じ土地の近くで
// 生まれた国にだけ、その土地の固定名を使えるようにする。
let fixedProperNamePlaces = [];
// 細かい地域セル（地図幅の1/32）ごとの「その土地で使われていた国名」の記憶。
// 1セルに複数の前身国を残し、距離・大陸・気候で重み付けして解釈する。
// 同じ土地に後継国・再興国が生まれたとき、前身の名前や文化を引き継ぐために使う。
let regionNameMemory = {};
// 都市タイルごとの「その都市を押さえていた国」の記憶。
// 同じ都市（特に旧首都）を押さえて生まれた国は、地域セルがずれていても
// 前身の後継とみなして名前の継承を強めるために使う。
let cityNameMemory = {};
// 国名の継承度合い（0〜100%、ゲームルール設定のスライダー）。
// 既定85%で、率への対応も以前より強めにしてある。0%でほぼランダム命名、
// 100%でほぼ必ず前身名かその派生名になる。既存国の名前は変えず、
// 設定変更後に生まれる国から効く。
const DEFAULT_NAME_INHERITANCE_LEVEL = 85;
let nameInheritanceLevel = DEFAULT_NAME_INHERITANCE_LEVEL;

// ---- 世界統計（統治コスト導入の第一段階: 観測のみ） ----
// 拡大が常に得で終盤が一強で凍る問題に負のフィードバック（統治コスト）を
// 入れる前に、まず分布を測るための年次記録。判定・バランスには一切使わず、
// 乱数も消費しない（Math.random を呼ばない）ので、既存の挙動は変わらない。
// governanceStage は統治コストの有効段階。0 = 未導入（観測のみ）。
// 段階を上げる実装を入れたら、ここを上げて統計と比較できるようにする。
const WORLD_STATS_VERSION = 1;
const GOVERNANCE_COST_STAGE = 0;
let worldSeed = null;
let worldStats = freshWorldStats(null, 1);

function freshWorldStats(seed, startedYear) {
    return {
        version: WORLD_STATS_VERSION,
        governanceStage: GOVERNANCE_COST_STAGE,
        seed: Number.isInteger(seed) ? seed : null,
        startedYear: Number.isFinite(startedYear) ? startedYear : 1,
        records: [],
        currentOver50Streak: 0,
        maxOver50Streak: 0,
        hasExceeded50: false,
        reMultipolarYear: null,
        maxNationRatioEver: 0,
        maxNationRatioYear: null
    };
}

// シードは記録用。Math.random の消費順序を変えないため、
// crypto / 時刻から作り、乱数列そのものには触らない。
function generateWorldSeed() {
    try {
        const buf = new Uint32Array(1);
        crypto.getRandomValues(buf);
        return buf[0];
    } catch (e) {
        return (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
    }
}

function percentileOf(sortedValues, q) {
    if (!sortedValues.length) return 0;
    const idx = Math.min(sortedValues.length - 1,
        Math.max(0, Math.ceil(q * sortedValues.length) - 1));
    return sortedValues[idx];
}

function medianOf(sortedValues) {
    if (!sortedValues.length) return 0;
    const mid = Math.floor(sortedValues.length / 2);
    return sortedValues.length % 2
        ? sortedValues[mid]
        : (sortedValues[mid - 1] + sortedValues[mid]) / 2;
}

// 現在の世界のスナップショット。読み取りのみで、状態も乱数も変えない。
function computeWorldStatsSnapshot() {
    const living = nations.filter(n => !n.isDead);
    const landTiles = getLandTileCount();
    let maxNation = null;
    let maxTiles = 0;
    let independentCount = 0;
    const cityCounts = [];
    for (const n of living) {
        const tiles = Array.isArray(n.tiles) ? n.tiles.length : 0;
        if (tiles > maxTiles) { maxTiles = tiles; maxNation = n; }
        if (!n.isPuppet) independentCount++;
        cityCounts.push(Array.isArray(n.cities) ? n.cities.length : 0);
    }
    cityCounts.sort((a, b) => a - b);
    return {
        year,
        maxNationRatio: landTiles > 0
            ? Math.round((maxTiles / landTiles) * 10000) / 10000 : 0,
        maxNationId: maxNation ? maxNation.id : -1,
        maxNationTiles: maxTiles,
        landTiles,
        nationCount: living.length,
        independentCount,
        cityMax: cityCounts.length ? cityCounts[cityCounts.length - 1] : 0,
        cityMedian: medianOf(cityCounts),
        cityP90: percentileOf(cityCounts, 0.9)
    };
}

// 年次記録。simulateTick の冒頭（その年の処理と乱数消費の前）で呼ぶ。
function recordWorldStatsYear() {
    if (!worldStats || !Array.isArray(worldStats.records)) {
        worldStats = freshWorldStats(worldSeed, year);
    }
    const records = worldStats.records;
    if (records.length && records[records.length - 1].year === year) return;
    if (!nations.some(n => !n.isDead)) return;
    const snap = computeWorldStatsSnapshot();
    records.push(snap);
    if (snap.maxNationRatio > 0.5) {
        worldStats.hasExceeded50 = true;
        worldStats.currentOver50Streak++;
        if (worldStats.currentOver50Streak > worldStats.maxOver50Streak) {
            worldStats.maxOver50Streak = worldStats.currentOver50Streak;
        }
    } else {
        worldStats.currentOver50Streak = 0;
        // 50%超を経験した後、40%未満へ戻った最初の年を再多極化とみなす。
        if (worldStats.hasExceeded50 && worldStats.reMultipolarYear === null
            && snap.maxNationRatio < 0.4) {
            worldStats.reMultipolarYear = snap.year;
        }
    }
    if (snap.maxNationRatio > worldStats.maxNationRatioEver) {
        worldStats.maxNationRatioEver = snap.maxNationRatio;
        worldStats.maxNationRatioYear = snap.year;
    }
}

// セーブから読んだ統計を検証・補完する。旧セーブに無ければ空で補い、
// シードは不明（null）のままにする。集計値は記録から再計算する。
function normalizeWorldStats(value, legacySeed) {
    const seed = value && Number.isInteger(value.seed) ? value.seed
        : (Number.isInteger(legacySeed) ? legacySeed : null);
    const stats = freshWorldStats(seed,
        value && Number.isFinite(value.startedYear) ? value.startedYear : year);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return stats;
    if (Number.isInteger(value.version) && value.version > 0) stats.version = value.version;
    if (Number.isInteger(value.governanceStage) && value.governanceStage >= 0) {
        stats.governanceStage = value.governanceStage;
    }
    if (Array.isArray(value.records)) {
        stats.records = value.records
            .filter(r => r && typeof r === 'object' && Number.isFinite(r.year))
            .slice(-200000)
            .map(r => ({
                year: r.year,
                maxNationRatio: clamp(toFiniteNumber(r.maxNationRatio, 0), 0, 1),
                maxNationId: Number.isInteger(r.maxNationId) ? r.maxNationId : -1,
                maxNationTiles: Math.max(0, Math.floor(toFiniteNumber(r.maxNationTiles, 0))),
                landTiles: Math.max(0, Math.floor(toFiniteNumber(r.landTiles, 0))),
                nationCount: Math.max(0, Math.floor(toFiniteNumber(r.nationCount, 0))),
                independentCount: Math.max(0, Math.floor(toFiniteNumber(r.independentCount, 0))),
                cityMax: Math.max(0, Math.floor(toFiniteNumber(r.cityMax, 0))),
                cityMedian: Math.max(0, toFiniteNumber(r.cityMedian, 0)),
                cityP90: Math.max(0, toFiniteNumber(r.cityP90, 0))
            }));
    }
    for (const r of stats.records) {
        if (r.maxNationRatio > 0.5) {
            stats.hasExceeded50 = true;
            stats.currentOver50Streak++;
            stats.maxOver50Streak = Math.max(stats.maxOver50Streak, stats.currentOver50Streak);
        } else {
            stats.currentOver50Streak = 0;
            if (stats.hasExceeded50 && stats.reMultipolarYear === null
                && r.maxNationRatio < 0.4) {
                stats.reMultipolarYear = r.year;
            }
        }
        if (r.maxNationRatio > stats.maxNationRatioEver) {
            stats.maxNationRatioEver = r.maxNationRatio;
            stats.maxNationRatioYear = r.year;
        }
    }
    return stats;
}

// コピー・共有用の統計オブジェクト。分布（中央値・上位分位）で見るための集計付き。
function buildWorldStatsExport() {
    const ratios = worldStats.records.map(r => r.maxNationRatio).sort((a, b) => a - b);
    return {
        statsVersion: worldStats.version,
        governanceStage: worldStats.governanceStage,
        seed: worldStats.seed,
        scenario: activeScenario,
        mapSize: width,
        startedYear: worldStats.startedYear,
        currentYear: year,
        summary: {
            yearsRecorded: worldStats.records.length,
            maxNationRatioMedian: Math.round(medianOf(ratios) * 10000) / 10000,
            maxNationRatioP90: Math.round(percentileOf(ratios, 0.9) * 10000) / 10000,
            maxNationRatioEver: worldStats.maxNationRatioEver,
            maxNationRatioYear: worldStats.maxNationRatioYear,
            maxOver50Streak: worldStats.maxOver50Streak,
            currentOver50Streak: worldStats.currentOver50Streak,
            reMultipolarYear: worldStats.reMultipolarYear
        },
        current: computeWorldStatsSnapshot(),
        records: worldStats.records
    };
}

function openWorldStatsModal() {
    const modal = document.getElementById('stats-modal');
    if (!modal) return;
    const data = buildWorldStatsExport();
    const pct = v => (v * 100).toFixed(1) + '%';
    const lines = [
        `記録年数: ${data.summary.yearsRecorded}年（第${data.startedYear}年〜第${data.currentYear}年）`,
        `シード: ${data.seed === null ? '不明（旧セーブ）' : data.seed}`,
        `統計バージョン: ${data.statsVersion} / 統治コスト段階: ${data.governanceStage}（0=未導入・観測のみ）`,
        `現在の最大国家比率: ${pct(data.current.maxNationRatio)}（国家${data.current.nationCount}・独立${data.current.independentCount}）`,
        `最大国家比率の中央値: ${pct(data.summary.maxNationRatioMedian)} / 90パーセンタイル: ${pct(data.summary.maxNationRatioP90)}`,
        `最大国家比率の最高: ${pct(data.summary.maxNationRatioEver)}`
            + (data.summary.maxNationRatioYear === null ? '' : `（第${data.summary.maxNationRatioYear}年）`),
        `50%超の最長連続: ${data.summary.maxOver50Streak}年（現在 ${data.summary.currentOver50Streak}年）`,
        `再多極化した年: ${data.summary.reMultipolarYear === null ? 'まだ' : '第' + data.summary.reMultipolarYear + '年'}`,
        `都市数分布（現在）: 最大${data.current.cityMax} / 中央値${data.current.cityMedian} / 90パーセンタイル${data.current.cityP90}`
    ];
    document.getElementById('stats-summary').innerText = lines.join('\n');
    document.getElementById('stats-json').value = JSON.stringify(data);
    modal.style.display = 'block';
}

async function copyWorldStatsJson() {
    const el = document.getElementById('stats-json');
    if (!el) return;
    el.value = JSON.stringify(buildWorldStatsExport());
    try {
        await navigator.clipboard.writeText(el.value);
        log("世界統計のJSONをコピーしました。", "log-info");
    } catch (e) {
        el.focus();
        el.select();
        log("自動コピーできませんでした。選択したJSONを手動でコピーしてください。", "log-info");
    }
}

const CLIMATE_INFO = [
    { name: '海洋', color: '#173b59' },
    { name: '熱帯', color: '#24a148' },
    { name: '乾燥帯', color: '#d7a84b' },
    { name: '温帯', color: '#75b85a' },
    { name: '寒帯', color: '#5e9bc2' },
    { name: '極地', color: '#e8f3f7' },
    { name: '高山', color: '#9b8f86' }
];

function isIsolationistNation(nation) {
    return isIsolationismEnabled && !!nation && nation.isIsolationist === true;
}

// 国家の首都・都市・重心から、その国名が属する土地の位置を取り出す。
// セーブから復元した直後のプレーンオブジェクトでも使えるよう、
// メソッドには依存しない。
function fixedProperPlacesForNation(nation) {
    if (!nation || typeof nation.baseName !== 'string' || nation.baseName.length === 0 || !width) return [];
    const places = [];
    const seenTiles = new Set();
    const addTile = (tileIdx, isCapital) => {
        if (!Number.isInteger(tileIdx) || tileIdx < 0 || tileIdx >= width * height) return;
        if (seenTiles.has(tileIdx)) return;
        seenTiles.add(tileIdx);
        places.push({
            baseName: nation.baseName,
            cultureType: nation.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
            x: tileIdx % width,
            y: Math.floor(tileIdx / width),
            nationId: Number.isInteger(nation.id) ? nation.id : -1,
            isCapital: !!isCapital
        });
    };
    if (Array.isArray(nation.cities)) {
        nation.cities.forEach((city, idx) => addTile(city && city.tileIdx, idx === 0));
    }
    if (places.length === 0 && Array.isArray(nation.tiles) && nation.tiles.length > 0) {
        addTile(nation.tiles[0], true);
    }
    if (places.length === 0 && nation.centroid
        && Number.isFinite(nation.centroid.x) && Number.isFinite(nation.centroid.y)
        && (nation.centroid.x || nation.centroid.y)) {
        addTile(Math.round(nation.centroid.y) * width + Math.round(nation.centroid.x), true);
    }
    return places;
}

function captureFixedProperNamePool() {
    const named = nations.filter(n => n && typeof n.baseName === 'string' && n.baseName.length > 0);
    fixedProperNamePool = [...new Set(named.map(n => n.baseName))];
    fixedProperNamePlaces = named.flatMap(n => fixedProperPlacesForNation(n));
}

// 位置記録の無い旧セーブでは、現在の国家・地域メモリ・都市メモリから
// 固定名の土地を復元する。復元できない名前は、場所不明のまま
// ランダムに使うことはせず、土地判定の候補から外す。
function ensureFixedProperNamePlaces() {
    if (!Array.isArray(fixedProperNamePlaces)) fixedProperNamePlaces = [];
    if (!fixedProperNamePool || fixedProperNamePool.length === 0) return;
    const known = new Set(fixedProperNamePlaces.map(place => place && place.baseName));
    const missing = new Set(fixedProperNamePool.filter(name => !known.has(name)));
    if (missing.size === 0) return;
    nations.forEach(nation => {
        if (!nation || !missing.has(nation.baseName)) return;
        fixedProperNamePlaces.push(...fixedProperPlacesForNation(nation));
    });
    Object.values(regionNameMemory || {}).forEach(stored => {
        (Array.isArray(stored) ? stored : [stored]).forEach(entry => {
            if (!entry || !missing.has(entry.baseName)) return;
            if (!Number.isFinite(entry.x) || !Number.isFinite(entry.y)) return;
            fixedProperNamePlaces.push({
                baseName: entry.baseName,
                cultureType: entry.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                x: entry.x, y: entry.y,
                nationId: Number.isInteger(entry.nationId) ? entry.nationId : -1,
                isCapital: false
            });
        });
    });
    Object.entries(cityNameMemory || {}).forEach(([tile, entry]) => {
        if (!entry || !missing.has(entry.baseName)) return;
        const tileIdx = parseInt(tile, 10);
        if (!Number.isInteger(tileIdx) || !width) return;
        fixedProperNamePlaces.push({
            baseName: entry.baseName,
            cultureType: entry.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
            x: Number.isFinite(entry.x) ? entry.x : tileIdx % width,
            y: Number.isFinite(entry.y) ? entry.y : Math.floor(tileIdx / width),
            nationId: Number.isInteger(entry.nationId) ? entry.nationId : -1,
            isCapital: entry.isCapital === true
        });
    });
}

// 固定名の土地と建国地の結びつき（0〜1）。地域前身判定と同じく
// 地図幅に比例する距離減衰を使い、小・中・大マップで相対挙動を揃える。
// 海を挟んだ土地の名前は、近くても別地域として門番以下まで落とす。
function fixedProperPlaceScore(place, x, y, tileIdx) {
    const dist = Math.hypot((place.x ?? x) - x, (place.y ?? y) - y);
    const scale = Math.max(6, (width || 128) / 10);
    let score = Math.exp(-(dist * dist) / (scale * scale));
    const placeTile = Math.round(place.y) * width + Math.round(place.x);
    const hereContinent = Number.isInteger(continentMap[tileIdx]) ? continentMap[tileIdx] : -1;
    const thereContinent = Number.isInteger(continentMap[placeTile]) ? continentMap[placeTile] : -1;
    if (hereContinent !== -1 && thereContinent !== -1) {
        score *= hereContinent === thereContinent ? 1 : 0.1;
    } else {
        score *= 0.85;
    }
    return { score: Math.min(1, score), dist: dist };
}

// 建国地に最も近い固定名を前身候補として返す。生存国が使っている
// 名前は奪わず、滅亡国の固定名は同じ土地の後継国が引き継げる。
function findFixedProperPredecessor(tileIdx, excludeId = -1) {
    if (!isFixedProperNamesEnabled || fixedProperNamePool.length === 0) return null;
    if (!Number.isInteger(tileIdx) || tileIdx < 0 || !width) return null;
    ensureFixedProperNamePlaces();
    const pool = new Set(fixedProperNamePool);
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    let best = null;
    fixedProperNamePlaces.forEach(place => {
        if (!place || !pool.has(place.baseName)) return;
        const { score, dist } = fixedProperPlaceScore(place, x, y, tileIdx);
        if (!best || score > best.score
            || (score === best.score && place.isCapital && !best.isCapital)) {
            best = {
                baseName: place.baseName,
                cultureType: place.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                x: place.x, y: place.y,
                nationId: place.nationId,
                isCapital: !!place.isCapital,
                score: score, dist: dist, living: false
            };
        }
    });
    // その土地の固定名を生存国が使っている場合は、次点の別の土地の
    // 名前を代わりに持ち込まず、固定名なしとして扱う。
    if (best && isLivingBaseNameTaken(best.baseName, excludeId)) return null;
    return best;
}

// 固定名を単独で引く経路（独立・反乱）用。土地スコアが門番以下なら
// 継承度合いが最大でも使わず、スコア0.7以上で満額、間は減衰する。
// preferredName は分裂元の国名など、土地との連続性が既に保証された名前。
function getFixedProperName(excludeId = -1, tileIdx = null, preferredName = null) {
    if (!isFixedProperNamesEnabled || fixedProperNamePool.length === 0) return null;
    if (preferredName && fixedProperNamePool.includes(preferredName)) return preferredName;
    let tile = tileIdx;
    if (!Number.isInteger(tile) || tile < 0) {
        const nation = nations.find(n => n && n.id === excludeId);
        const places = nation ? fixedProperPlacesForNation(nation) : [];
        tile = places.length > 0 ? Math.round(places[0].y) * width + Math.round(places[0].x) : null;
    }
    if (!Number.isInteger(tile) || tile < 0 || !width) return null;
    const candidate = findFixedProperPredecessor(tile, excludeId);
    if (!candidate || candidate.score <= 0.15) return null;
    const placeFactor = Math.max(0, Math.min(1, (candidate.score - 0.15) / 0.55));
    return Math.random() < nameInheritanceRates().exact * placeFactor
        ? candidate.baseName : null;
}

let alliances = [];
// 同盟判定用スナップショット（年1回）。下の getAllianceSnapshot 参照。
let allianceSnapshot = null;
let allianceIdCounter = 0;
let organizations = [];
let orgIdCounter = 0;
const UNITED_NATIONS_NAME = "国際連合";
let hasExperiencedHighWorldTension = false;
let isUnitedNationsEstablished = false;

let concertDuration = 0;
let concertMembers = []; // List of great power nation IDs in the concert
let isWorldUnified = false;

let partitionPacts = [];
let pactIdCounter = 0;

function getGreatPowers() {
    // Sort active, independent, non-puppet nations by their total power score.
    const candidates = nations.filter(n => !n.isDead && !n.isPuppet);
    const scored = candidates.map(n => {
        let totalGdp = n.gdp;
        let totalPop = n.pop;
        let totalMil = n.getMilitaryPower();
        let totalTiles = n.tiles.length;
        
        nations.forEach(p => {
            if (p.isPuppet && p.masterId === n.id && !p.isDead) {
                totalGdp += p.gdp;
                totalPop += p.pop;
                totalMil += p.getMilitaryPower();
                totalTiles += p.tiles.length;
            }
        });
        
        const score = totalGdp + (totalPop / 100) + (totalMil * 10) + (totalTiles * 50);
        return { nation: n, score: score };
    });
    
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map(item => item.nation);
}

// ズーム・パン用
let zoomLevel = 1.0;
let panX = 0;
let panY = 0;
// 地図の回転（平面回転、自由角度）。0で北が上（従来表示）。
// 斜め見下ろし（tilt）ではなく、2次元のまま地図自体を回す。
// 描画と座標判定（getGridPos）で同じ変換の順・逆を使うので、
// クリック/ホバーは回してもずれない。
let mapRotationDeg = 0;

// 角度を -180〜180 度に正規化する（不正値は0）。
function normalizeMapRotationDeg(value) {
    if (!Number.isFinite(value)) return 0;
    let deg = value % 360;
    if (deg > 180) deg -= 360;
    if (deg <= -180) deg += 360;
    return deg;
}

// 中心基準のワールド座標 (wx, wy) への回転変換:
//   tx = cos * wx - sin * wy
//   ty = sin * wx + cos * wy
// 逆変換は wx = cos * tx + sin * ty、wy = -sin * tx + cos * ty。
function mapRotationTransform() {
    const rad = normalizeMapRotationDeg(mapRotationDeg) * Math.PI / 180;
    return { rad, cos: Math.cos(rad), sin: Math.sin(rad) };
}

// ラベル描画時の内側の回転角。地図全体は外側で mapRad だけ回って
// いるので、画面上での文字の角度は mapRad + 戻り値になる。
// 追従オフ（既定）: baseAngle - mapRad を返し、画面上の角度は
//   baseAngle のまま（地図を回しても文字は回らない）。
// 追従オン: baseAngle を返し、画面上の角度は baseAngle + mapRad
//   （文字も地図と一緒に回る）。
// baseAngle は国名・同盟名では領土の形に合わせた visualAngle、
// 戦術ラベル・戦線の数字では 0（水平）。
function labelInnerRotationRad(baseAngle, mapRad,
    cameraFollow = isLabelCameraFollowEnabled) {
    const base = Number.isFinite(baseAngle) ? baseAngle : 0;
    const map = Number.isFinite(mapRad) ? mapRad : 0;
    return cameraFollow === true ? base : base - map;
}

// 宗主国とその傀儡国の間、または同じ宗主国を持つ傀儡国同士の国境か。
// この国境だけ点線で描き、他の国境は従来通り実線にする。
function isPuppetBorder(o1, o2, nationsById) {
    if (o1 < 0 || o2 < 0 || o1 === o2) return false;
    const a = nationsById[o1];
    const b = nationsById[o2];
    if (!a || !b) return false;
    if (a.isPuppet && a.masterId === o2) return true;
    if (b.isPuppet && b.masterId === o1) return true;
    return a.isPuppet && b.isPuppet && a.masterId !== -1 && a.masterId === b.masterId;
}

let isPanning = false;
let lastMouseX = 0;
let lastMouseY = 0;
let isSpacePressed = false;
let mouseDownX = 0;
let mouseDownY = 0;
let lastTouchDistance = 0;
let lastTouchCenter = { x: 0, y: 0 };
// 二本指ジェスチャー（Googleマップ風）: 回転・ピンチズーム・パンを
// 判別してどれか一つに固定するのではなく、毎回の動きから角度差・
// 距離比・中心移動をそのまま同時に適用する。実機では指を回す動きに
// 距離や中心の変化が必ず混ざるため、判別固定だと回転に入れず
// 「回せない」状態になりやすい。
let lastTwoFinger = null; // { center, distance, angleDeg }
let isMouseRotating = false;
let mouseRotateLastAngleDeg = 0;
let mouseRotateLastX = 0;

// 角度差を -180〜180 度に正規化する（回転ジェスチャーの差分用）。
function angleDeltaDeg(fromDeg, toDeg) {
    return normalizeMapRotationDeg(toDeg - fromDeg);
}

function setMapRotationDeg(value) {
    mapRotationDeg = normalizeMapRotationDeg(value);
}

// 北が上に近い角度（±6度以内）では0度に吸着させる。
function snapMapRotationToNorth() {
    if (Math.abs(normalizeMapRotationDeg(mapRotationDeg)) <= 6) setMapRotationDeg(0);
}

// 画面上の点（中心基準の相対座標 relX, relY）の下にあるワールド位置が
// 動かないよう、回転に合わせてパンを補正する。
function rotatePanAroundPoint(relX, relY, deltaDeg) {
    const rad = deltaDeg * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const vx = relX - panX;
    const vy = relY - panY;
    panX = relX - (cos * vx - sin * vy);
    panY = relY - (sin * vx + cos * vy);
}

// マウス操作用
let mousePressed = false;
let mouseButton = 0; // 0:Left, 2:Right

function isNationNameTaken(name, excludeId = -1) {
    return nations.some(n => n.id !== excludeId && n.name === name);
}

function isBaseNameTaken(name, excludeId = -1) {
    return nations.some(n => n.id !== excludeId && n.baseName === name);
}

function isCityNameTaken(name) {
    for (const n of nations) {
        if (n.cities.some(c => c.name === name)) return true;
    }
    return false;
}

// ---- 立地に基づく国名の連続性 ----
// 以前は国名が完全ランダムで、同じ土地に生まれた国同士に何の繋がりもなかった。
// ここでは (1) 細かい地域セル（32×32相当）ごとに複数の前身国の名前・文化を
// 記憶し、距離減衰・大陸（海を挟むか）・気候で重み付けして、滅亡後に同じ土地へ
// 生まれた国がその名前を引き継ぐ／派生名を名乗る、(2) 細セルごとに決まる
// 「地域の語根」を近傍セルと距離で混ぜて、近隣国の音の系統を滑らかに揃える、
// (3) 島・沿岸・山地・河川・気候・緯度といった立地を名前の語彙に反映する、
// の3点で連続性を高める。都市判定（旧首都・旧都市）とも組み合わせる。

// 継承度合いスライダー値から、各継承確率への対応を一か所で決める。
// 以前より同じスライダー値でも重く効く対応にしてある（既定も75→85%）。
// exact: 滅亡した前身名をそのまま名乗る確率（既定85%で約89%、上限97%）
// variant: そのまま名乗らなかった／生存中の親から分かれた場合に派生名になる確率
// culture / cultureHint: 文化（漢字系/音節系）の系統を引き継ぐ確率
// location: 前身がいない土地で、地域語根＋立地語彙の名前を作る確率
//   （外れた場合は従来のランダム命名。63%以上では常に立地由来になる）
function clampNameInheritanceLevel(value) {
    return Number.isFinite(value)
        ? Math.min(100, Math.max(0, Math.round(value)))
        : DEFAULT_NAME_INHERITANCE_LEVEL;
}

function nameInheritanceRates(level = nameInheritanceLevel) {
    const t = clampNameInheritanceLevel(level) / 100;
    return {
        level: clampNameInheritanceLevel(level),
        exact: Math.min(0.97, Math.pow(t, 0.75)),
        variant: Math.min(0.995, 1.02 * Math.sqrt(t)),
        culture: Math.min(0.995, Math.pow(t, 0.4)),
        cultureHint: 0.95 * Math.sqrt(t),
        location: Math.min(1, 1.6 * t)
    };
}

const NAME_SYLLABLES = ["アル", "バン", "シー", "ドル", "エル", "ファ", "ゴル", "ハン", "イル", "ジョ", "ロル", "ノル", "ティ", "ウル", "ヴァ", "カイ", "レイ", "セイ", "ノア", "ルア", "ミア", "シア", "リア", "キア", "ゼル", "ヴェル", "ベル", "デル", "テル", "ネル", "メル", "セル", "ケル", "ヴァル", "ガル", "ザル", "サル", "タル", "ナル", "マル", "ラル"];

// 国名・都市名の語彙。以前は全漢字プールから無差別に引いていたため
// 「哀眼」「泥血」のような響きの悪い組み合わせが出ていた。先頭に置く字、
// 地名らしい末尾、熟語として成立する二字を分けて組み立てる。
const KANJI_NAME_LEADS = ["蒼", "碧", "朱", "玄", "紫", "紅", "白", "黒", "金", "銀", "鉄", "玉", "龍", "鳳", "麟", "鶴", "鷹", "狼", "虎", "獅", "鯨", "天", "星", "月", "日", "暁", "旭", "霞", "嵐", "雪", "氷", "霜", "雷", "風", "雲", "海", "潮", "波", "涛", "皇", "聖", "神", "霊", "幻", "翠", "桜", "楓", "藤", "蘭", "菊", "梅", "松", "竹", "炎", "焔", "光", "輝", "凛", "玲", "瑠", "璃", "琥", "珀", "真", "珠", "剛", "剣", "槍", "弓", "盾", "鎧", "翼", "翔", "凌", "凱", "栄", "華", "錦", "綾", "紗", "絹"];
const KANJI_NAME_TAILS = ["原", "嶺", "峰", "岳", "都", "京", "州", "領", "邦", "藩", "港", "津", "浦", "浜", "島", "岬", "湾", "峡", "谷", "丘", "陵", "野", "森", "湖", "河", "川", "城", "塞", "塔", "門", "橋", "宮", "殿", "苑", "泉", "滝", "崖", "礁", "渚", "洲", "崎", "埼", "涯", "圏", "域", "郷"];
const KANJI_NAME_WORDS = ["蒼穹", "碧海", "朱雀", "玄武", "白虎", "青龍", "星霜", "月華", "日輪", "暁天", "旭日", "雷鳴", "嵐峰", "雪嶺", "霜原", "氷原", "波濤", "海原", "山嶺", "森羅", "翡翠", "琥珀", "真珠", "金剛", "鉄壁", "皇都", "聖都", "龍脈", "鳳凰", "麒麟", "凌雲", "紫電", "紅蓮", "蒼炎", "碧落", "幽玄", "玲瓏", "瑠璃", "天翔", "翔天", "破軍", "凱旋", "栄華", "錦秋", "桜華", "楓嵐", "藤波", "蘭香", "菊水", "梅香", "松風", "竹林", "炎獄", "光輝", "凛然", "剣岳", "弓張", "盾島", "翼港", "覇道", "征夷", "天涯", "海涯", "星海", "月海", "雲海", "霧島", "朝霧", "夕凪", "凪海", "潮騒", "磯波", "渚月", "汀洲", "汀波", "蒼天", "碧天", "玄天", "紫天", "龍天", "鳳天"];
// 音節系（カタカナ）の語幹と接尾辞。-ia/-land/-mark/-gard/-heim/-stan/-reich 等に相当。
const NAME_STEMS = ["アル", "ヴェル", "ゼル", "カイ", "レイ", "セイ", "ノア", "ルア", "ミア", "シア", "リア", "キア", "ヴィア", "ザール", "マルク", "ドール", "ミール", "サール", "トール", "ヴェール", "ノール", "イール", "アイン", "ライン", "クレア", "セリア", "アリア", "エリス", "ルナ", "ステラ", "アストラ", "ルクス", "ノクス", "ヴェスパ", "ゼニス", "アビス", "エーテル", "コスモス", "カオス", "オーロラ", "ゼフィール", "ボレアス", "エウロス", "アウロラ", "セラフィム", "ケルビム", "サリエル", "アザゼル", "ベリアル", "ルシファー", "ワルキューレ", "ヴァルハラ", "アスガルド", "ミドガルド", "ニヴルヘイム", "ムスペルヘイム", "アルフヘイム", "ヴァナヘイム", "ヨトゥンヘイム", "ジークフリート", "ブリュンヒルデ"];
const NAME_ENDINGS = ["イア", "ランド", "マルク", "ガルド", "ヘイム", "スタン", "ライヒ", "ブルク", "ドール", "ヴィア", "ミア", "リア", "ニア", "ティア", "ルド", "ガルト", "ベルク", "ハイム", "ヴェール", "ノール", "ミール", "サール", "トール", "イール", "アイン", "ライン", "クレア", "セリア", "エリス", "オルド", "アルド", "エルド", "イルド", "オルム", "アルム", "エイム", "オイム", "ニアン", "リアン", "ティアン", "ヴィアン", "ミアール", "リアール"];

function pickNamePart(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

// 漢字系の基本名。root（地域の語根）と geo（立地の字）があれば系統・土地に寄せる。
function composeKanjiBaseName(root = null, geoKanji = null) {
    const geo = (geoKanji && geoKanji.length) ? geoKanji : null;
    for (let i = 0; i < 20; i++) {
        const roll = Math.random();
        let name;
        if (roll < 0.22) {
            // 熟語として成立する二字。語根を含むものがあれば半分はそちら。
            const withRoot = root ? KANJI_NAME_WORDS.filter(w => w.includes(root)) : [];
            name = (withRoot.length && Math.random() < 0.5) ? pickNamePart(withRoot) : pickNamePart(KANJI_NAME_WORDS);
            if (Math.random() < 0.15) name += pickNamePart(["原", "嶺", "峰", "都", "京", "州", "領", "邦", "港", "島", "湾", "圏", "域", "郷"]);
        } else if (roll < 0.62) {
            name = (root || pickNamePart(KANJI_NAME_LEADS)) + pickNamePart(KANJI_NAME_TAILS);
        } else if (roll < 0.88 && geo) {
            // 立地の字は末尾か、格好いい先頭字の後ろに置く（海紗のような逆転を避ける）。
            name = Math.random() < 0.6
                ? pickNamePart(geo) + pickNamePart(KANJI_NAME_TAILS)
                : (root || pickNamePart(KANJI_NAME_LEADS)) + pickNamePart(geo);
        } else {
            name = pickNamePart(KANJI_NAME_WORDS);
        }
        // 同じ字の重なり（島島・鉄鉄等）は避ける。
        if (name.length >= 2 && new Set(name).size === name.length) return name;
    }
    return pickNamePart(KANJI_NAME_WORDS);
}

// 音節系の基本名。語幹＋接尾辞を軸に、立地の音も混ぜる。
function composeKatakanaBaseName(root = null, geoSyl = null, compact = false) {
    const geo = (geoSyl && geoSyl.length) ? geoSyl : null;
    for (let i = 0; i < 20; i++) {
        const stem = root || pickNamePart(NAME_STEMS);
        // 長い語幹（ヴァルハラ等）はそれ自体で国名として成立するので、
        // 接尾辞は付けないか短いものだけにする。
        if (stem.length >= 5) {
            return Math.random() < 0.7 ? stem : stem + pickNamePart(["イア", "ルド", "ニア"]);
        }
        const roll = Math.random();
        let name, part = '';
        if (roll < 0.45) {
            part = pickNamePart(NAME_ENDINGS);
            name = stem + part;
        } else if (roll < 0.65 && geo) {
            part = pickNamePart(geo);
            name = Math.random() < 0.5 ? stem + part : part + stem;
        } else if (roll < 0.85) {
            part = pickNamePart(NAME_SYLLABLES);
            name = stem + part;
        } else {
            part = pickNamePart(NAME_SYLLABLES);
            name = stem + part + (compact ? '' : pickNamePart(NAME_ENDINGS));
        }
        // 語幹や部品が二度出る名前（ドールドル等）は避ける。
        if (part && (stem.includes(part) || part.includes(stem))) continue;
        if (name.length >= 3 && name.length <= (compact ? 7 : 9)) return name;
    }
    return pickNamePart(NAME_STEMS) + pickNamePart(NAME_ENDINGS);
}

function isLivingBaseNameTaken(name, excludeId = -1) {
    // 滅亡国の名前は再興国が引き継げるよう、重複判定は生存国だけに限る。
    return nations.some(n => n.id !== excludeId && !n.isDead && n.baseName === name);
}

// 地域メモリの細セル。以前は地図を8×8に分けていたが、32×32相当まで細かくし、
// 同じ大地域の中でも土地ごとに前身を区別できるようにする。
function regionCellSize() {
    return Math.max(2, Math.round((width || 128) / 32));
}

// 前身候補を探す半径（タイル）。細セル化で届く範囲まで狭くならないよう、
// 探索範囲は従来の大セル（幅/8）の3セル分程度を保ち、順位付けだけを細かくする。
function regionSearchRadius() {
    return Math.max(10, Math.round((width || 128) / 5));
}

function regionKeyForXY(x, y) {
    const cell = regionCellSize();
    return Math.floor(x / cell) + ',' + Math.floor(y / cell);
}

// その土地で使われていた名前を地域セルへ記録する（首都・都市のセル）。
function rememberRegionName(nation, tileIdx) {
    if (!nation || !nation.baseName || !width) return;
    const tiles = [];
    if (Number.isInteger(tileIdx) && tileIdx >= 0) tiles.push(tileIdx);
    if (Array.isArray(nation.cities)) {
        nation.cities.forEach(c => { if (Number.isInteger(c.tileIdx)) tiles.push(c.tileIdx); });
    }
    if (tiles.length === 0 && Array.isArray(nation.tiles) && nation.tiles.length > 0) {
        tiles.push(nation.tiles[0]);
    }
    if (tiles.length === 0 && nation.centroid && (nation.centroid.x || nation.centroid.y)) {
        tiles.push(Math.round(nation.centroid.y) * width + Math.round(nation.centroid.x));
    }
    tiles.forEach(t => {
        if (t < 0 || t >= width * height) return;
        const x = t % width, y = Math.floor(t / width);
        const key = regionKeyForXY(x, y);
        const entry = {
            baseName: nation.baseName,
            cultureType: nation.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
            year: year,
            x: x, y: y,
            nationId: nation.id,
            // 海を挟んだ土地と混同しないよう大陸IDと気候も残す。
            continent: Number.isInteger(continentMap[t]) ? continentMap[t] : -1,
            climate: Number.isInteger(climateGrid[t]) ? climateGrid[t] : 3
        };
        // 1つの細セルに複数の前身国を残す（新しい順、最大4国）。
        // 以前は最後に記録した国で上書きされ、重なっていた前身が消えていた。
        const existing = Array.isArray(regionNameMemory[key])
            ? regionNameMemory[key]
            : (regionNameMemory[key] ? [regionNameMemory[key]] : []);
        regionNameMemory[key] = [entry,
            ...existing.filter(e => e && e.nationId !== nation.id && e.baseName !== nation.baseName)
        ].slice(0, 4);
    });
    // 都市ごとの所有国も記録する。首都（cities[0]）かどうかで重みが変わる。
    // 都市が他国へ移っても、次にその国の記録が更新されるまでは旧所有国が残るため、
    // 滅亡した前身国の旧首都を押さえた後継国を判定できる。
    if (Array.isArray(nation.cities)) {
        nation.cities.forEach((city, idx) => {
            if (!city || !Number.isInteger(city.tileIdx)) return;
            if (city.tileIdx < 0 || city.tileIdx >= width * height) return;
            cityNameMemory[city.tileIdx] = {
                baseName: nation.baseName,
                cultureType: nation.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                year: year,
                x: city.tileIdx % width, y: Math.floor(city.tileIdx / width),
                nationId: nation.id,
                cityName: typeof city.name === 'string' ? city.name : '',
                isCapital: idx === 0
            };
        });
    }
}

// 都市名から接尾辞（市・府・京など）を除いた固有名部分。
function cityNamePrefix(cityName) {
    if (typeof cityName !== 'string') return '';
    return cityName.replace(/[市府京都港要塞町宿領]+$/, '');
}

// 都市に基づく前身判定。
// 新国の首都タイル（tileIdx）が前身国の旧首都そのものなら最も強く、
// 旧都市そのもの・近傍の旧首都／旧都市の順に弱くなる。あわせて、
// 新国が既に押さえている都市・領土に前身国の都市が多く含まれるほど強める。
// 地域セル判定と違いセル境界に縛られないため、セルがずれていても継承が働く。
// 戻り値の score は 0〜1。生存国の都市は名前を奪わないので文化の参考だけに使う。
function findCityPredecessor(nation, tileIdx, parent = null) {
    const empty = { inherit: null, cultureHint: null, score: 0 };
    if (!Number.isInteger(tileIdx) || tileIdx < 0 || !width) return empty;
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    const nearRadius = Math.max(3, (width || 128) / 23);
    const heldCityTiles = new Set(
        (nation && Array.isArray(nation.cities) ? nation.cities : [])
            .map(c => c && c.tileIdx).filter(t => Number.isInteger(t)));
    const heldTiles = new Set(nation && Array.isArray(nation.tiles) ? nation.tiles : []);
    // 候補国ごとに、都市との近さ・保有割合を集計する。
    const candidates = new Map();
    const considerCity = (entry) => {
        if (!entry || !entry.baseName || !Number.isInteger(entry.tileIdx)) return;
        if (nation && entry.nationId === nation.id) return;
        if (parent && entry.nationId !== parent.id) return;
        const cx = entry.tileIdx % width, cy = Math.floor(entry.tileIdx / width);
        const dist = Math.hypot(cx - x, cy - y);
        const held = heldCityTiles.has(entry.tileIdx) || heldTiles.has(entry.tileIdx);
        if (dist > nearRadius && !held) return;
        // 同じ都市そのものが最強。近傍は距離で減衰し、首都は都市より重い。
        let proximity = 0;
        if (dist === 0) proximity = entry.isCapital ? 1 : 0.8;
        else if (dist <= nearRadius) {
            const decay = 1 - dist / (nearRadius + 1);
            proximity = (entry.isCapital ? 0.7 : 0.55) * decay;
        }
        if (held) proximity = Math.max(proximity, entry.isCapital ? 0.9 : 0.7);
        const key = entry.nationId + '|' + entry.baseName;
        let cand = candidates.get(key);
        if (!cand) {
            cand = {
                baseName: entry.baseName,
                cultureType: entry.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                year: entry.year ?? 0,
                x: cx, y: cy,
                nationId: entry.nationId,
                cityName: entry.cityName || '',
                isCapital: !!entry.isCapital,
                proximity: 0, cityCount: 0, heldCount: 0, heldCapital: false
            };
            candidates.set(key, cand);
        }
        cand.cityCount++;
        if (held) {
            cand.heldCount++;
            if (entry.isCapital) cand.heldCapital = true;
        }
        if (proximity > cand.proximity) {
            cand.proximity = proximity;
            cand.x = cx; cand.y = cy;
            cand.cityName = entry.cityName || cand.cityName;
            cand.isCapital = !!entry.isCapital;
            cand.year = Math.max(cand.year, entry.year ?? 0);
        }
    };
    // 記憶に残る旧都市と、現在各国が持つ都市の両方を見る。
    Object.entries(cityNameMemory).forEach(([tile, entry]) => {
        considerCity({ ...entry, tileIdx: parseInt(tile, 10) });
    });
    nations.forEach(owner => {
        if (!owner || !owner.baseName || !Array.isArray(owner.cities)) return;
        owner.cities.forEach((city, idx) => {
            if (!city || !Number.isInteger(city.tileIdx)) return;
            considerCity({
                baseName: owner.baseName, cultureType: owner.cultureType,
                year: year, nationId: owner.id,
                cityName: city.name || '', isCapital: idx === 0, tileIdx: city.tileIdx
            });
        });
    });
    let best = null, bestScore = 0, cultureHint = null, hintScore = 0;
    candidates.forEach(cand => {
        // 前身国の都市をどれだけ押さえているかも加味する（首都保有は特に重い）。
        const heldRatio = cand.cityCount > 0 ? cand.heldCount / cand.cityCount : 0;
        let score = cand.proximity;
        if (heldRatio > 0) score = Math.max(score, 0.45 + 0.45 * heldRatio);
        if (cand.heldCapital) score = Math.max(score, 0.9);
        // 首都名が前身の国名と連続している（例: ◯◯府）場合も後継らしさが増す。
        const prefix = cityNamePrefix(cand.cityName);
        if (prefix && (prefix === cand.baseName || cand.baseName.startsWith(prefix))) {
            score = Math.min(1, score + 0.05);
        }
        cand.score = Math.min(1, score);
        const holder = nations.find(n => n.id === cand.nationId);
        const living = parent ? !parent.isDead : !!(holder && !holder.isDead);
        if (living && !parent) {
            if (cand.score >= 0.15 && cand.score > hintScore) { hintScore = cand.score; cultureHint = cand.cultureType; }
            return;
        }
        if (cand.score > bestScore
            || (cand.score === bestScore && best && cand.year > best.year)) {
            best = cand; bestScore = cand.score;
        }
    });
    if (!best) return { inherit: null, cultureHint: cultureHint, score: 0 };
    return {
        inherit: { ...best, living: parent ? !parent.isDead : false },
        cultureHint: cultureHint,
        score: bestScore
    };
}

// 都市スコア・地域スコアで継承確率を押し上げる。スライダー0%では土地が
// 一致してもほぼ継承せず、100%では同じ土地の後継国はほぼ必ず継承する。
function inheritanceBoostedRates(rates, score) {
    const t = rates.level / 100;
    const boost = Math.max(0, Math.min(1, score || 0)) * t;
    const raise = (p, cap) => Math.min(cap, p + (1 - p) * boost);
    return {
        ...rates,
        exact: raise(rates.exact, 0.99),
        variant: raise(rates.variant, 0.995),
        culture: raise(rates.culture, 0.995),
        cultureHint: raise(rates.cultureHint, 0.97)
    };
}

// 近くの土地にいた前身国を探す。細セル（32×32相当）のメモリを探索半径まで
// 見て、距離減衰・大陸（海を挟むか）・気候・新しさでスコア付けする。
// 生存国の名前は奪わない（文化の系統だけ参考にする）。滅亡国の名前は継承候補。
// 戻り値の score は 0〜1 で、同じ土地・同じ大陸ほど1に近い。
function regionalPredecessorScore(entry, x, y, tileIdx) {
    const dist = Math.hypot((entry.x ?? x) - x, (entry.y ?? y) - y);
    const scale = Math.max(6, (width || 128) / 10);
    let score = Math.exp(-(dist * dist) / (scale * scale));
    const hereContinent = Number.isInteger(continentMap[tileIdx]) ? continentMap[tileIdx] : -1;
    const thereContinent = Number.isInteger(entry.continent) ? entry.continent : -1;
    if (hereContinent !== -1 && thereContinent !== -1) {
        // 海を挟んだ前身は、近くても別地域として弱く扱う。
        score *= hereContinent === thereContinent ? 1 : 0.2;
    } else {
        score *= 0.85;
    }
    const hereClimate = Number.isInteger(climateGrid[tileIdx]) ? climateGrid[tileIdx] : 3;
    if (Number.isInteger(entry.climate)) {
        score *= entry.climate === hereClimate ? 1.05 : 0.92;
    }
    return { score: Math.min(1, score), dist: dist };
}

function findRegionalPredecessor(tileIdx, excludeId = -1) {
    if (!Number.isInteger(tileIdx) || tileIdx < 0 || !width) return { inherit: null, cultureHint: null, score: 0 };
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    const cell = regionCellSize();
    const radius = regionSearchRadius();
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    const cellRadius = Math.ceil(radius / cell);
    let best = null, bestScore = 0, cultureHint = null, hintScore = 0;
    const consider = (entry, weight = 1) => {
        if (!entry || !entry.baseName || entry.nationId === excludeId) return;
        const { score, dist } = regionalPredecessorScore(entry, x, y, tileIdx);
        if (dist > radius) return;
        const weighted = score * weight;
        const holder = nations.find(n => n.id === entry.nationId);
        if (holder && !holder.isDead) {
            if (weighted >= 0.15 && weighted > hintScore) { hintScore = weighted; cultureHint = entry.cultureType; }
            return;
        }
        // スコア優先、同程度なら新しい前身を優先。
        if (weighted > bestScore + 0.02
            || (weighted >= bestScore - 0.02 && best && (entry.year ?? 0) > (best.year ?? 0))) {
            best = entry; bestScore = Math.max(bestScore, weighted);
        }
    };
    for (let dy = -cellRadius; dy <= cellRadius; dy++) {
        for (let dx = -cellRadius; dx <= cellRadius; dx++) {
            const stored = regionNameMemory[(cx + dx) + ',' + (cy + dy)];
            if (!stored) continue;
            // 旧形式（単一オブジェクト）も読めるようにする。
            (Array.isArray(stored) ? stored : [stored]).forEach(entry => consider(entry));
        }
    }
    // 地域メモリに無い滅亡国も、重心が近ければ前身候補にする（重みは少し下げる）。
    nations.forEach(n => {
        if (!n.isDead || !n.baseName || n.id === excludeId) return;
        if (!n.centroid || (!n.centroid.x && !n.centroid.y)) return;
        const tile = Math.round(n.centroid.y) * width + Math.round(n.centroid.x);
        consider({
            baseName: n.baseName, cultureType: n.cultureType, year: 0,
            x: n.centroid.x, y: n.centroid.y, nationId: n.id,
            continent: Number.isInteger(continentMap[tile]) ? continentMap[tile] : -1,
            climate: Number.isInteger(climateGrid[tile]) ? climateGrid[tile] : 3
        }, 0.7);
    });
    return { inherit: best, cultureHint: cultureHint, score: best ? bestScore : 0 };
}

// 細セルごとに決まる語根。同じ細セルの国名に共通の音・字が混ざり系統が揃う。
// セル境界で急に変わらないよう、位置が境界に近いほど隣セルの語根も混ぜる。
function regionalCellRoot(cx, cy, cultureType) {
    let h = (cx * 374761393 + cy * 668265263) >>> 0;
    h = ((h ^ (h >> 13)) * 1274126177) >>> 0;
    if (cultureType === 'KANJI') return KANJI_NAME_LEADS[h % KANJI_NAME_LEADS.length];
    return NAME_STEMS[h % NAME_STEMS.length];
}

function regionalNameRoot(tileIdx, cultureType) {
    const cell = regionCellSize();
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    const cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    // セル内での相対位置。中心では自セルの語根、境界では隣セルと半々に近づく。
    const fx = (x - cx * cell + 0.5) / cell;
    const fy = (y - cy * cell + 0.5) / cell;
    const candidates = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            const wx = Math.max(0, 1 - Math.abs(fx - (dx + 0.5)));
            const wy = Math.max(0, 1 - Math.abs(fy - (dy + 0.5)));
            const w = wx * wy;
            if (w > 0) candidates.push({ root: regionalCellRoot(cx + dx, cy + dy, cultureType), w: w });
        }
    }
    let roll = Math.random() * candidates.reduce((sum, c) => sum + c.w, 0);
    for (const c of candidates) {
        roll -= c.w;
        if (roll <= 0) return c.root;
    }
    return candidates[0].root;
}

// 立地（島・沿岸・山地・河川・気候・緯度）から名前の語彙候補を作る。
function geographicNameParts(tileIdx) {
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    let water = 0, mountain = 0, river = 0, total = 0;
    const waterDirs = { n: 0, s: 0, e: 0, w: 0 };
    // 走査半径も地図幅に比例させる（中マップ128で従来の±5）。
    // 固定だと小マップ64では相対的に広すぎて内陸でも沿岸・島の語彙に
    // なりやすく、大マップ256では狭すぎて沿岸判定が鈍くなる。
    const geoRadius = Math.max(2, Math.round(((width || 128) / 128) * 5));
    for (let dy = -geoRadius; dy <= geoRadius; dy++) {
        for (let dx = -geoRadius; dx <= geoRadius; dx++) {
            const nx = x + dx, ny = y + dy;
            total++;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height || grid[ny * width + nx] === 0) {
                water++;
                if (dy < 0) waterDirs.n++;
                if (dy > 0) waterDirs.s++;
                if (dx > 0) waterDirs.e++;
                if (dx < 0) waterDirs.w++;
                continue;
            }
            const t = grid[ny * width + nx];
            if (t === 2) mountain++;
            else if (t === 3 || t === 4) river++;
        }
    }
    const waterRatio = total > 0 ? water / total : 0;
    const climate = climateGrid[tileIdx] ?? 3; // 1熱帯 2乾燥 3温帯 4寒帯 5極地 6高山
    const latRatio = height > 1 ? y / (height - 1) : 0.5;
    const kanji = [], syl = [];
    // 四方に海がある土地は島、一方向だけなら沿岸として語彙を分ける。
    const surroundedByWater = waterDirs.n > 0 && waterDirs.s > 0 && waterDirs.e > 0 && waterDirs.w > 0;
    if (waterRatio >= 0.3 && surroundedByWater) { kanji.push('島', '海', '潮', '洋', '渚', '礁', '岬'); syl.push('マリ', 'シー', 'アイ', 'オー', 'マリン', 'オシア', 'アイラ'); }
    else if (waterRatio >= 0.1) { kanji.push('港', '浜', '岸', '海', '渚', '岬', '湾'); syl.push('ポル', 'マリ', 'シー', 'ポルト', 'マリナ'); }
    if (mountain / Math.max(1, total) >= 0.12 || grid[tileIdx] === 2) { kanji.push('山', '岳', '峰', '岩', '嶺', '崖', '巌'); syl.push('モン', 'アル', 'ロク', 'ベルク', 'モンテ'); }
    if (river > 0) { kanji.push('河', '川', '湖', '泉', '滝', '洲'); syl.push('リバ', 'フル', 'アクア'); }
    if (climate === 1) { kanji.push('翠', '碧', '夏', '陽', '椰'); syl.push('サン', 'トロ', 'ヴェルデ'); }
    else if (climate === 2) { kanji.push('砂', '陽', '乾', '漠', '炎'); syl.push('サン', 'デュン', 'サハル'); }
    else if (climate === 4) { kanji.push('雪', '霜', '凛'); syl.push('ノル', 'スノ', 'フロス'); }
    else if (climate === 5) { kanji.push('氷', '雪', '極', '凛'); syl.push('ノル', 'アイ', 'グラシ'); }
    else if (climate === 6) { kanji.push('岳', '峰', '雲', '嶺'); syl.push('モン', 'アルプ'); }
    else { kanji.push('緑', '森', '和', '翠', '桜'); syl.push('ヴェル', 'シル', 'フロル'); }
    if (latRatio < 0.18 || latRatio > 0.82) { kanji.push('雪', '霜'); syl.push('ノル'); }
    else if (latRatio > 0.38 && latRatio < 0.62) { kanji.push('陽', '夏'); syl.push('サン'); }
    if (water === 0) { kanji.push('土', '田', '央', '原', '野'); syl.push('テラ', 'グラン', 'プラナ'); }
    return { kanji: kanji, syl: syl, waterRatio: waterRatio };
}

// 前身名からの派生名（東◯◯・新◯◯・ニュー◯◯・立地語＋◯◯ 等）。
function variantBaseName(baseName, tileIdx, refX, refY, cultureType, excludeId = -1) {
    if (!baseName) return null;
    const geo = geographicNameParts(tileIdx);
    const x = tileIdx % width, y = Math.floor(tileIdx / width);
    const dx = x - (refX ?? x), dy = y - (refY ?? y);
    const candidates = [];
    if (cultureType === 'KANJI') {
        const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? '東' : '西') : (dy >= 0 ? '南' : '北');
        candidates.push(dir + baseName, '新' + baseName,
            baseName + geo.kanji[Math.floor(Math.random() * geo.kanji.length)],
            '大' + baseName,
            baseName + pickNamePart(KANJI_NAME_TAILS));
    } else {
        const dir = Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'イー' : 'ウェ') : (dy >= 0 ? 'サウ' : 'ノル');
        candidates.push(dir + baseName, 'ニュー' + baseName,
            geo.syl[Math.floor(Math.random() * geo.syl.length)] + baseName,
            baseName + geo.syl[Math.floor(Math.random() * geo.syl.length)],
            baseName + pickNamePart(NAME_ENDINGS));
    }
    // 候補の順序を少し混ぜて、毎回同じ派生形にならないようにする。
    candidates.sort(() => Math.random() - 0.5);
    // 派生名が無関係な滅亡国の名前と偶然一致しないよう、過去の全国家と照合する。
    return candidates.find(name => name !== baseName && !isBaseNameTaken(name, excludeId)) || null;
}

// 立地と前身を踏まえた基本名の生成。parent があれば分裂・独立の親国家。
function generateLocationBaseName(nation, tileIdx, parent = null) {
    if (!Number.isInteger(tileIdx) || tileIdx < 0 || !width) return nation.generateBaseName();

    const regional = parent ? { inherit: null, cultureHint: null, score: 0 } : findRegionalPredecessor(tileIdx, nation.id);
    // 都市判定: 同じ旧首都・旧都市を押さえた国は前身の後継とみなす。
    // 地域セルがずれていても働くため、都市スコアが高い前身は地域判定より優先する。
    const city = findCityPredecessor(nation, tileIdx, parent);
    let predecessor = parent
        ? { baseName: parent.baseName, cultureType: parent.cultureType, x: parent.centroid?.x, y: parent.centroid?.y, living: !parent.isDead }
        : (regional.inherit ? { ...regional.inherit, living: false } : null);
    let cityScore = 0;
    // 地域スコアも継承の重さに効かせる。都市判定が前身を差し替えた場合は
    // 都市スコアを、地域判定の前身が残った場合は地域スコアを使う。
    let placeScore = regional.score || 0;
    if (city.inherit) {
        if (parent || !predecessor
            || city.inherit.baseName === predecessor.baseName
            || city.score >= 0.45) {
            predecessor = { ...city.inherit };
            cityScore = city.score;
            placeScore = Math.max(cityScore, predecessor.baseName === regional.inherit?.baseName ? placeScore : 0);
        }
    }
    // 固有名詞固定化中は、初期国家の名前も「その土地の前身」としてだけ扱う。
    // 以前はここでプールからランダムに引いて即返していたため、土地スコアの
    // 減衰も継承度合いも迂回し、全然違う場所の国の名前を継承していた。
    // 固定名の土地が建国地に十分近い場合だけ前身候補にし、以下で
    // 通常の前身と同じ土地スコア減衰・継承率を適用する。
    if (!parent) {
        const fixed = findFixedProperPredecessor(tileIdx, nation.id);
        if (fixed) {
            if (predecessor && predecessor.baseName === fixed.baseName) {
                placeScore = Math.max(placeScore, fixed.score);
            } else if (!predecessor || fixed.score > placeScore) {
                predecessor = { ...fixed };
                cityScore = 0;
                placeScore = fixed.score;
            }
        }
    }
    const cultureHint = regional.cultureHint || city.cultureHint;

    const rates = inheritanceBoostedRates(nameInheritanceRates(), Math.max(cityScore, placeScore));
    // 親国から分かれた国ではなく、土地の記憶から前身を引いた場合は、
    // その土地との結びつき（スコア）が弱いほど継承率を落とす。
    // 以前は探索半径（地図幅の20%）内に滅亡国が1つでもいれば、遠くても
    // ほぼ満額でその名前を継承してしまい、無関係な他国の名前を名乗る
    // 新政府が多かった。同じ土地・同じ旧首都（スコア0.7以上）では従来通り
    // 重く継承し、スコア0.15以下では継承しない。
    if (!parent && predecessor) {
        const placeFactor = Math.max(0, Math.min(1, (placeScore - 0.15) / 0.55));
        rates.exact *= placeFactor;
        rates.variant *= placeFactor;
        rates.culture *= placeFactor;
    }
    // 文化（漢字系/音節系）も土地の系統を引き継ぐ。
    if (predecessor && predecessor.cultureType && Math.random() < rates.culture) {
        nation.cultureType = predecessor.cultureType;
    } else if (cultureHint && Math.random() < rates.cultureHint) {
        nation.cultureType = cultureHint;
    }

    if (predecessor && predecessor.baseName) {
        // 滅亡した前身の名前は、そのまま再興国が名乗ることが多い。
        if (!predecessor.living
            && !isLivingBaseNameTaken(predecessor.baseName, nation.id)
            && Math.random() < rates.exact) {
            return predecessor.baseName;
        }
        // 生存中の親から分かれた国や、再興でも名を変える場合は派生名にする。
        if (Math.random() < rates.variant) {
            const variant = variantBaseName(predecessor.baseName, tileIdx,
                predecessor.x, predecessor.y, nation.cultureType, nation.id);
            if (variant) return variant;
        }
        // 同じ都市を押さえた後継国は、その都市名を冠することもある。
        // スライダー0%では起きず、度合いと都市スコアが高いほど起きやすい。
        if (!predecessor.living && predecessor.cityName && cityScore >= 0.45
            && Math.random() < cityScore * (rates.level / 100)) {
            const prefix = cityNamePrefix(predecessor.cityName);
            if (prefix && prefix !== predecessor.baseName
                && !isLivingBaseNameTaken(prefix, nation.id)) {
                return prefix;
            }
        }
    }

    // 前身がいない土地では、地域の語根＋立地の語彙で新しい名前を作る。
    // 継承度合いが低いときは、一定割合で従来のランダム命名に戻る。
    if (Math.random() >= rates.location) return nation.generateBaseName();
    const geo = geographicNameParts(tileIdx);
    const root = regionalNameRoot(tileIdx, nation.cultureType);
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    for (let i = 0; i < 100; i++) {
        const name = nation.cultureType === 'KANJI'
            ? composeKanjiBaseName(root, geo.kanji)
            : composeKatakanaBaseName(root, geo.syl);
        // 新規命名が無関係な滅亡国の名前と偶然一致しないよう過去の全国家と照合する。
        if (!isBaseNameTaken(name, nation.id)) return name;
    }
    return nation.generateBaseName();
}

// 分裂・独立・反乱で生まれる国へ、親の文化と系譜を引き継がせる。
function inheritNameCulture(child, parent) {
    if (!child || !parent) return;
    // 文化の系統も継承度合いに連動させる（0%では親と無関係に決まる）。
    if (parent.cultureType && Math.random() < nameInheritanceRates().culture) {
        child.cultureType = parent.cultureType;
    }
    child.parentName = parent.baseName || '';
}

/**
 * 海を越えて未開拓地（ownerGrid == -1）を探索する (BFS)
 */
function findUnclaimedLandAcrossSea(startIdx, maxDist) {
    const queue = [{ idx: startIdx, dist: 0 }];
    const visited = new Set();
    visited.add(startIdx);

    while (queue.length > 0) {
        const { idx, dist } = queue.shift();
        if (dist >= maxDist) continue;

        const cx = idx % width;
        const cy = Math.floor(idx / width);

        const neighbors = [[0,1],[0,-1],[1,0],[-1,0]];
        for (const [dx, dy] of neighbors) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                const nIdx = ny * width + nx;
                if (visited.has(nIdx)) continue;
                visited.add(nIdx);

                const tileType = grid[nIdx];
                const owner = ownerGrid[nIdx];

                if (tileType === 0) {
                    // 水（海）タイルの場合は航行を継続
                    queue.push({ idx: nIdx, dist: dist + 1 });
                } else if (tileType === 1 || tileType === 2) {
                    // 陸地または山岳
                    if (owner === -1) {
                        // 未所属の土地。海を渡ってきたことを保証するため dist >= 1 をチェック
                        if (dist >= 1) {
                            return nIdx;
                        }
                    }
                }
            }
        }
    }
    return -1;
}

function updateContinents() {
    // 大陸判定は地形だけで決まる。地形世代が同じなら再計算しない
    // （宣戦・講和・傀儡化などで mapDirty が立ってもここは素通りする）。
    if (continentTerrainRevision === terrainRevision
            && continentMap.length === width * height) return;
    continentMap = new Array(width * height).fill(-1);
    let currentContinentId = 0;

    for (let i = 0; i < width * height; i++) {
        // Skip water or already visited
        if (grid[i] === 0 || continentMap[i] !== -1) continue;

        // Start BFS（queue.shift() は要素数に比例するためインデックスで進める）
        const queue = [i];
        continentMap[i] = currentContinentId;

        for (let head = 0; head < queue.length; head++) {
            const curr = queue[head];
            const cx = curr % width;
            const cy = Math.floor(curr / width);

            if (cy + 1 < height) {
                const nIdx = curr + width;
                if (grid[nIdx] !== 0 && continentMap[nIdx] === -1) {
                    continentMap[nIdx] = currentContinentId;
                    queue.push(nIdx);
                }
            }
            if (cy > 0) {
                const nIdx = curr - width;
                if (grid[nIdx] !== 0 && continentMap[nIdx] === -1) {
                    continentMap[nIdx] = currentContinentId;
                    queue.push(nIdx);
                }
            }
            if (cx + 1 < width) {
                const nIdx = curr + 1;
                if (grid[nIdx] !== 0 && continentMap[nIdx] === -1) {
                    continentMap[nIdx] = currentContinentId;
                    queue.push(nIdx);
                }
            }
            if (cx > 0) {
                const nIdx = curr - 1;
                if (grid[nIdx] !== 0 && continentMap[nIdx] === -1) {
                    continentMap[nIdx] = currentContinentId;
                    queue.push(nIdx);
                }
            }
        }
        currentContinentId++;
    }
    continentTerrainRevision = terrainRevision;
}

/**
 * 初期化
 */
window.onload = () => {
    canvas = document.getElementById('gameCanvas');
    ctx = canvas.getContext('2d');
    
    // キャンバスサイズ調整
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    // グリッド初期化 (画面サイズに応じてデフォルト設定)
    let defaultSize = 128;
    if (window.innerWidth <= 768) {
        defaultSize = 64; // スマホなどは小サイズ
    }
    document.getElementById('mapSize').value = defaultSize;
    initGrid(defaultSize);

    // イベントリスナー
    setupInput();
    
    // ループ開始
    loop();
};

function resizeCanvas() {
    const container = document.getElementById('canvas-wrapper');
    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
}

function initGrid(size) {
    width = size;
    height = size;
    grid = new Array(width * height).fill(0);
    elevationGrid = new Array(width * height).fill(0);
    climateGrid = new Array(width * height).fill(0);
    militaryGrid = new Array(width * height).fill(0);
    ownerGrid = new Array(width * height).fill(-1);
    continentMap = new Array(width * height).fill(-1);
    invalidateTerrainCaches();
    allianceSnapshot = null;
    nations = [];
    alliances = [];
    allianceIdCounter = 0;
    organizations = [];
    orgIdCounter = 0;
    worldTension = 0;
    hasExperiencedHighWorldTension = false;
    isUnitedNationsEstablished = false;
    hasShownInternationalModal = false;
    hasShownAlliedNationsModal = false;
    isDemocracyDefeated = false;
    isSocialismDefeated = false;
    hasHadDemocracy = false;
    hasHadSocialism = false;
    isWorldUnified = false;
    partitionPacts = [];
    pactIdCounter = 0;
    fixedProperNamePool = [];
    fixedProperNamePlaces = [];
    regionNameMemory = {};
    cityNameMemory = {};
    worldSeed = null;
    worldStats = freshWorldStats(null, 1);
    isDrawing = true;
    year = 1;
    renderRevision++;
    document.getElementById('log').innerHTML = '';
}

// Simple Value Noise 2D
const noise2D = (function() {
    const tableSize = 256;
    const r = new Array(tableSize);
    const permutation = new Array(tableSize * 2);

    for (let i = 0; i < tableSize; i++) {
        r[i] = Math.random();
        permutation[i] = i;
    }

    for (let i = 0; i < tableSize; i++) {
        const j = Math.floor(Math.random() * tableSize);
        const temp = permutation[i];
        permutation[i] = permutation[j];
        permutation[j] = temp;
        permutation[i + tableSize] = permutation[i];
    }

    function lerp(t, a, b) {
        return a + t * (b - a);
    }

    function fade(t) {
        return t * t * t * (t * (t * 6 - 15) + 10);
    }

    return function(x, y) {
        const xi = Math.floor(x) & 255;
        const yi = Math.floor(y) & 255;
        const xf = x - Math.floor(x);
        const yf = y - Math.floor(y);

        const u = fade(xf);
        const v = fade(yf);

        const aa = r[permutation[permutation[xi] + yi]];
        const ab = r[permutation[permutation[xi] + yi + 1]];
        const ba = r[permutation[permutation[xi + 1] + yi]];
        const bb = r[permutation[permutation[xi + 1] + yi + 1]];

        return lerp(v, lerp(u, aa, ba), lerp(u, ab, bb));
    };
})();

function fbm(x, y, octaves) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for(let i=0; i<octaves; i++) {
        val += noise2D(x*freq, y*freq) * amp;
        amp *= 0.5;
        freq *= 2;
    }
    return val;
}

function getTouchDistance(e) {
    if (e.touches.length < 2) return 0;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
}

function getTouchAngleDeg(e) {
    if (e.touches.length < 2) return 0;
    const dx = e.touches[1].clientX - e.touches[0].clientX;
    const dy = e.touches[1].clientY - e.touches[0].clientY;
    return Math.atan2(dy, dx) * 180 / Math.PI;
}

function getTouchCenter(e) {
    if (e.touches.length < 2) return { x: 0, y: 0 };
    return {
        x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        y: (e.touches[0].clientY + e.touches[1].clientY) / 2
    };
}

/**
 * 入力処理
 */
function setupInput() {
    // 1. キーボードSpaceキーの監視
    window.addEventListener('keydown', e => {
        if (e.code === 'Space') {
            isSpacePressed = true;
            if (document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'SELECT') {
                e.preventDefault();
            }
        }
    });
    window.addEventListener('keyup', e => {
        if (e.code === 'Space') {
            isSpacePressed = false;
        }
    });
    // 地図ボタン廃止に伴う代替: Nで北を上へ、0で表示リセット。
    window.addEventListener('keydown', e => {
        const tag = document.activeElement && document.activeElement.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.code === 'KeyN') {
            setMapRotationDeg(0);
        } else if (e.code === 'Digit0' || e.code === 'Numpad0') {
            zoomLevel = 1.0;
            panX = 0;
            panY = 0;
            setMapRotationDeg(0);
        }
    });

    // 2. マウスホイールによるズーム (カーソル位置中心)
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        
        // Canvasの中心を基準とした相対座標
        const rx = mx - rect.width / 2;
        const ry = my - rect.height / 2;
        
        // ズーム方向
        const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
        const newZoom = clamp(zoomLevel * factor, 0.5, 10.0);
        
        // カーソル中心を維持するための数学的変換
        panX = rx - (rx - panX) * (newZoom / zoomLevel);
        panY = ry - (ry - panY) * (newZoom / zoomLevel);
        zoomLevel = newZoom;
    }, { passive: false });

    // 3. マウスドラッグ & 描画/パン
    canvas.addEventListener('mousedown', e => {
        mouseDownX = e.clientX;
        mouseDownY = e.clientY;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;

        // Ctrl+ドラッグ / Alt+ドラッグで地図を回転（二本指回転のマウス版）。
        // macOSではCtrl+クリックが右クリック扱い（button=2）になるため、
        // ボタンは問わない。キャンバス中心の周りを掴んで回す感覚で、
        // 中心に近い場合は横移動量で回す。
        if ((e.ctrlKey || e.altKey) && (e.button === 0 || e.button === 2)) {
            isMouseRotating = true;
            isPanning = false;
            mousePressed = false;
            const rect = canvas.getBoundingClientRect();
            mouseRotateLastAngleDeg = Math.atan2(
                e.clientY - rect.top - rect.height / 2,
                e.clientX - rect.left - rect.width / 2
            ) * 180 / Math.PI;
            mouseRotateLastX = e.clientX;
            canvas.style.cursor = 'grabbing';
            return;
        }
        
        // パン開始条件: 中クリック、Spaceキー押下、または描画/編集モードではない時
        const isMiddleClick = e.button === 1;
        const isRightClick = e.button === 2;
        const isDrawOrEdit = isDrawing || isTerrainEditMode;
        
        if (isMiddleClick || isSpacePressed || !isDrawOrEdit || (isRightClick && !isDrawOrEdit)) {
            isPanning = true;
            canvas.style.cursor = 'grabbing';
        } else {
            mousePressed = true;
            mouseButton = e.button;
            // 描画モード中は即座に描画
            handleDraw(e);
        }
    });

    canvas.addEventListener('mousemove', e => {
        if (isMouseRotating) {
            const rect = canvas.getBoundingClientRect();
            const relX = e.clientX - rect.left - rect.width / 2;
            const relY = e.clientY - rect.top - rect.height / 2;
            let deltaDeg;
            if (Math.hypot(relX, relY) < 30) {
                deltaDeg = (e.clientX - mouseRotateLastX) * 0.5;
            } else {
                const angleDeg = Math.atan2(relY, relX) * 180 / Math.PI;
                deltaDeg = angleDeltaDeg(mouseRotateLastAngleDeg, angleDeg);
                mouseRotateLastAngleDeg = angleDeg;
            }
            mouseRotateLastX = e.clientX;
            if (deltaDeg !== 0) {
                rotatePanAroundPoint(relX, relY, deltaDeg);
                setMapRotationDeg(mapRotationDeg + deltaDeg);
            }
        } else if (isPanning) {
            const dx = e.clientX - lastMouseX;
            const dy = e.clientY - lastMouseY;
            panX += dx;
            panY += dy;
            lastMouseX = e.clientX;
            lastMouseY = e.clientY;
        } else {
            if (mousePressed) {
                handleDraw(e);
            }
            handleHover(e);
        }
    });

    window.addEventListener('mouseup', e => {
        if (isMouseRotating) {
            isMouseRotating = false;
            snapMapRotationToNorth();
            canvas.style.cursor = 'crosshair';
        } else if (isPanning) {
            isPanning = false;
            canvas.style.cursor = 'crosshair';
            
            // ドラッグではなく、クリック（移動量がごく僅か）だった場合の選択処理
            const dist = Math.sqrt((e.clientX - mouseDownX) ** 2 + (e.clientY - mouseDownY) ** 2);
            if (dist < 5 && e.button === 0) {
                handleSelect(e);
            }
        } else if (mousePressed) {
            mousePressed = false;
            
            const dist = Math.sqrt((e.clientX - mouseDownX) ** 2 + (e.clientY - mouseDownY) ** 2);
            if (dist < 5 && e.button === 0) {
                handleSelect(e);
            }
        }
    });

    // iOS Safariのピンチ（ページズーム）ジェスチャーに二本指操作を
    // 取られないようにする。touch-action:none と併用。
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(type => {
        canvas.addEventListener(type, e => e.preventDefault(), { passive: false });
    });

    // 4. タッチスクリーン: 一本指パン/描画、二本指は回転+ピンチ+パン同時
    canvas.addEventListener('touchstart', e => {
        if (e.touches.length === 1) {
            const isDrawOrEdit = isDrawing || isTerrainEditMode;
            mouseDownX = e.touches[0].clientX;
            mouseDownY = e.touches[0].clientY;
            
            if (!isDrawOrEdit) {
                isPanning = true;
                lastMouseX = e.touches[0].clientX;
                lastMouseY = e.touches[0].clientY;
            } else {
                mousePressed = true;
                mouseButton = 0;
                handleDraw(e);
            }
        } else if (e.touches.length === 2) {
            isPanning = false;
            mousePressed = false;
            lastTouchDistance = getTouchDistance(e);
            lastTouchCenter = getTouchCenter(e);
            lastTwoFinger = {
                center: { ...lastTouchCenter },
                distance: lastTouchDistance,
                angleDeg: getTouchAngleDeg(e)
            };
        }
        e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchmove', e => {
        if (e.touches.length === 1) {
            if (isPanning) {
                const dx = e.touches[0].clientX - lastMouseX;
                const dy = e.touches[0].clientY - lastMouseY;
                panX += dx;
                panY += dy;
                lastMouseX = e.touches[0].clientX;
                lastMouseY = e.touches[0].clientY;
            } else if (mousePressed) {
                handleDraw(e);
            }
            handleHover(e);
        } else if (e.touches.length === 2) {
            const dist = getTouchDistance(e);
            const center = getTouchCenter(e);
            const angleDeg = getTouchAngleDeg(e);
            if (!lastTwoFinger) {
                lastTwoFinger = { center: { ...center }, distance: dist, angleDeg };
            } else {
                // 判別して固定せず、角度差・距離比・中心移動を同時に適用する
                // （Googleマップと同じ）。指を回す動きに混ざる距離・中心の
                // 変化で回転が握り潰されない。
                const rect = canvas.getBoundingClientRect();
                const rx = center.x - rect.left - rect.width / 2;
                const ry = center.y - rect.top - rect.height / 2;

                // パン（中心の移動分）
                panX += center.x - lastTwoFinger.center.x;
                panY += center.y - lastTwoFinger.center.y;

                // 回転（指の下の位置が動かないようパンを補正）
                const deltaDeg = angleDeltaDeg(lastTwoFinger.angleDeg, angleDeg);
                if (deltaDeg !== 0) {
                    rotatePanAroundPoint(rx, ry, deltaDeg);
                    setMapRotationDeg(mapRotationDeg + deltaDeg);
                }

                // ピンチズーム（中心を基準に）
                if (lastTwoFinger.distance > 0 && dist > 0) {
                    const factor = dist / lastTwoFinger.distance;
                    const newZoom = clamp(zoomLevel * factor, 0.5, 10.0);
                    panX = rx - (rx - panX) * (newZoom / zoomLevel);
                    panY = ry - (ry - panY) * (newZoom / zoomLevel);
                    zoomLevel = newZoom;
                }

                lastTwoFinger = { center: { ...center }, distance: dist, angleDeg };
            }
            lastTouchDistance = dist;
            lastTouchCenter = center;
        }
        e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('touchend', e => {
        if (isPanning) {
            isPanning = false;
            const clientX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : 0;
            const clientY = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : 0;
            const dist = Math.sqrt((clientX - mouseDownX) ** 2 + (clientY - mouseDownY) ** 2);
            if (dist < 5) {
                handleSelect(e);
            }
        } else if (mousePressed) {
            mousePressed = false;
            const clientX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : 0;
            const clientY = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : 0;
            const dist = Math.sqrt((clientX - mouseDownX) ** 2 + (clientY - mouseDownY) ** 2);
            if (dist < 5) {
                handleSelect(e);
            }
        }
        lastTouchDistance = 0;
        if (!e.touches || e.touches.length < 2) {
            if (lastTwoFinger) snapMapRotationToNorth();
            lastTwoFinger = null;
        }
    });

    canvas.addEventListener('touchcancel', () => {
        isPanning = false;
        mousePressed = false;
        lastTouchDistance = 0;
        lastTwoFinger = null;
    });

    // 右クリックメニュー無効化
    canvas.addEventListener('contextmenu', e => e.preventDefault());

    // UIボタン
    document.getElementById('mapSize').addEventListener('change', (e) => {
        initGrid(parseInt(e.target.value));
    });

    document.getElementById('scenarioSelect').addEventListener('change', (e) => {
        currentScenario = e.target.value;
    });

    document.getElementById('btn-generate').addEventListener('click', () => {
        generateWorld();
    });

    document.getElementById('btn-pause').addEventListener('click', () => {
        isPaused = !isPaused;
    });

    // 地図モードは順送りではなく、モードごとのボタンで直接切り替える。
    const mapModeButtons = document.querySelectorAll('.btn-map-mode');
    const syncMapModeButtons = () => {
        mapModeButtons.forEach((btn) => {
            const active = btn.dataset.mapMode === mapMode;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
    };
    mapModeButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            mapMode = btn.dataset.mapMode;
            syncMapModeButtons();
        });
    });
    syncMapModeButtons();

    document.getElementById('simSpeed').addEventListener('input', (e) => {
        simSpeed = parseInt(e.target.value);
    });

    const renderModeSelect = document.getElementById('renderMode');
    if (renderModeSelect) {
        let savedRenderMode = null;
        try {
            savedRenderMode = localStorage.getItem('terl-render-mode');
        } catch (err) {
            // プライベートモード等で localStorage が使えなくても起動を止めない。
            console.warn('localStorage を読み込めませんでした。', err);
        }
        if (savedRenderMode === 'lightweight' || savedRenderMode === 'standard') {
            renderMode = savedRenderMode;
        }
        renderModeSelect.value = renderMode;
        renderModeSelect.addEventListener('change', (e) => {
            renderMode = e.target.value === 'lightweight' ? 'lightweight' : 'standard';
            lightweightFrameCounter = 0;
            try {
                localStorage.setItem('terl-render-mode', renderMode);
            } catch (err) {
                console.warn('localStorage に保存できませんでした。', err);
            }
        });
    }

    function syncEditButtons() {
        const fillBtn = document.getElementById('btn-fill');
        const fillBtnSim = document.getElementById('btn-fill-sim');
        const brushBtn = document.getElementById('btn-brush');
        const brushBtnSim = document.getElementById('btn-brush-sim');

        const fillText = `塗りつぶしモード: ${isFillMode ? 'オン' : 'オフ'}`;
        const fillBg = isFillMode ? '#4db8ff' : '#34495e';
        const fillColor = isFillMode ? '#000' : '#ecf0f1';

        [fillBtn, fillBtnSim].forEach(btn => {
            if (btn) {
                btn.innerText = fillText;
                btn.style.background = fillBg;
                btn.style.color = fillColor;
            }
        });

        const brushText = `ブラシ: ${currentBrush === 1 ? '陸地' : '海'}`;
        const brushBg = currentBrush === 1 ? '#34495e' : '#2980b9';

        [brushBtn, brushBtnSim].forEach(btn => {
            if (btn) {
                btn.innerText = brushText;
                btn.style.background = brushBg;
            }
        });
    }

    document.getElementById('btn-fill').addEventListener('click', () => {
        isFillMode = !isFillMode;
        syncEditButtons();
    });

    document.getElementById('btn-fill-sim').addEventListener('click', () => {
        isFillMode = !isFillMode;
        syncEditButtons();
    });

    document.getElementById('btn-brush').addEventListener('click', () => {
        currentBrush = currentBrush === 1 ? 0 : 1;
        syncEditButtons();
    });

    document.getElementById('btn-brush-sim').addEventListener('click', () => {
        currentBrush = currentBrush === 1 ? 0 : 1;
        syncEditButtons();
    });

    document.getElementById('btn-terrain-edit').addEventListener('click', (e) => {
        isTerrainEditMode = !isTerrainEditMode;
        e.target.innerText = `🛠 地形編集: ${isTerrainEditMode ? 'オン' : 'オフ'}`;
        e.target.style.background = isTerrainEditMode ? '#e67e22' : '#d35400';
        document.getElementById('sim-edit-tools').style.display = isTerrainEditMode ? 'block' : 'none';
        
        if (isTerrainEditMode) {
            // 地形編集モード時は、一時的に地図モードを「地形」に切り替えると編集しやすいかも
            // ただし強制はしない
        }
    });

    document.getElementById('btn-history').addEventListener('click', () => {
        if (selectedNationId === -1) return;
        const n = nations.find(nat => nat.id === selectedNationId);
        if (!n) return;
        
        const list = document.getElementById('history-list');
        list.innerHTML = '';
        
        n.history.forEach(h => {
            const item = document.createElement('div');
            item.style.marginBottom = "5px";
            item.style.borderBottom = "1px solid #333";
            item.style.paddingBottom = "2px";
            item.innerText = `[Y${h.year}] ${h.event}`;
            list.appendChild(item);
        });
        
        document.getElementById('history-modal').style.display = 'block';
    });

    document.getElementById('btn-policy-tree').addEventListener('click', (e) => {
        const panel = document.getElementById('policy-tree-panel');
        const opening = panel.style.display === 'none';
        panel.style.display = opening ? 'block' : 'none';
        e.currentTarget.innerText = opening ? '🌿 政策ツリーを隠す' : '🌿 政策ツリーを表示';
        if (opening && selectedNationId !== -1) {
            const nation = nations.find(nat => nat.id === selectedNationId);
            if (nation) renderPolicyTree(nation);
        }
    });

    document.getElementById('btn-relations').addEventListener('click', () => {
        openRelationsModal();
    });

    document.getElementById('btn-command-attack').addEventListener('click', () => {
        openCommandAttackModal();
    });

    // 神の介入（停滞打破用）
    [['btn-intervene-civil-war', 'civil-war'],
     ['btn-intervene-paranoia', 'paranoia'],
     ['btn-intervene-coup', 'coup'],
     ['btn-intervene-crisis', 'crisis'],
     ['btn-intervene-assassinate', 'assassinate'],
     ['btn-intervene-liberate', 'liberate']].forEach(([id, kind]) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', () => interveneSelectedNation(kind));
    });

    document.getElementById('btn-command-attack-cancel').addEventListener('click', () => {
        document.getElementById('command-attack-modal').style.display = 'none';
    });

    document.getElementById('btn-command-attack-confirm').addEventListener('click', () => {
        const attacker = nations.find(nat => nat.id === selectedNationId);
        const targetId = parseInt(document.getElementById('command-attack-target').value, 10);
        const target = nations.find(nat => nat.id === targetId);
        if (!attacker || !target || attacker.id === target.id || attacker.isDead || target.isDead) return;

        if (attacker.atWarWith.includes(target.id)) {
            log(`${attacker.name}と${target.name}はすでに交戦中です。`, "log-info");
        } else {
            // 手動命令なので、通常のAIの宣戦条件（関係・距離・大規模国家の戦域制限）を使わない。
            attacker.relations[target.id] = -100;
            target.relations[attacker.id] = -100;
            declareWar(attacker, target, true, true);
        }
        document.getElementById('command-attack-modal').style.display = 'none';
        updateNationPanel();
        mapDirty = true;
        renderRevision++;
    });

    document.getElementById('btn-rulebook').addEventListener('click', () => {
        document.getElementById('rulebook-modal').style.display = 'block';
    });

    document.getElementById('btn-ranking').addEventListener('click', () => {
        openRankingModal();
    });

    document.getElementById('btn-alliances').addEventListener('click', () => {
        openAlliancesModal();
    });

    document.getElementById('btn-stats').addEventListener('click', () => {
        openWorldStatsModal();
    });
    document.getElementById('btn-copy-stats').addEventListener('click', () => {
        copyWorldStatsJson();
    });

    // Save/Load
    document.getElementById('btn-save').addEventListener('click', saveGame);
    
    const fileInput = document.getElementById('file-input');
    fileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            loadGame(e.target.files[0]);
            e.target.value = ''; // Reset
        }
    });

    document.getElementById('btn-load-menu').addEventListener('click', () => fileInput.click());
    document.getElementById('btn-load-sim').addEventListener('click', () => fileInput.click());

    // Edit Nation Modal
    document.getElementById('btn-edit-nation').addEventListener('click', openEditNationModal);
    document.getElementById('edit-n-basename').addEventListener('input', updateEditPreview);
    document.getElementById('edit-n-sys-broad').addEventListener('change', (e) => {
        updateDetailedAndSovereignOptions(e.target.value);
        updateEditPreview();
    });
    document.getElementById('edit-n-sys-detailed').addEventListener('change', updateEditPreview);
    document.getElementById('edit-n-struct').addEventListener('change', updateEditPreview);
    document.getElementById('edit-n-sov').addEventListener('change', updateEditPreview);
    document.getElementById('edit-n-eco').addEventListener('change', updateEditPreview);

    document.getElementById('btn-edit-cancel').addEventListener('click', () => {
        document.getElementById('edit-nation-modal').style.display = 'none';
    });

    document.getElementById('btn-edit-save').addEventListener('click', () => {
        if (selectedNationId === -1) return;
        const n = nations.find(nat => nat.id === selectedNationId);
        if (!n) return;

        n.baseName = document.getElementById('edit-n-basename').value;
        n.sysBroad = document.getElementById('edit-n-sys-broad').value;
        n.sysDetailed = document.getElementById('edit-n-sys-detailed').value;
        n.govType = n.sysDetailed;
        n.stateStruct = document.getElementById('edit-n-struct').value;
        n.sovereign = document.getElementById('edit-n-sov').value;
        n.ecoIdeology = document.getElementById('edit-n-eco').value;
        n.isIsolationist = document.getElementById('edit-n-isolationism').value === 'true';
        if (n.isIsolationist) n.isolationismManual = true;

        // If changed to democracy and had no parties, generate them
        if (n.sysBroad === '民主主義' && (!n.parties || n.parties.length === 0)) {
            n.generateParties();
        }

        n.updateName();
        updateNationPanel();
        mapDirty = true;
        renderRevision++;
        document.getElementById('edit-nation-modal').style.display = 'none';
        
        log(`${n.name}の国家体制が編集されました。`, "log-info");
    });

    // Game Rules Modal Setup
    const openGameRulesModal = () => {
        updateGameRulesUI();
        document.getElementById('game-rules-modal').style.display = 'block';
    };

    const btnGameRulesMenu = document.getElementById('btn-game-rules-menu');
    if (btnGameRulesMenu) {
        btnGameRulesMenu.addEventListener('click', openGameRulesModal);
    }
    const btnGameRulesSim = document.getElementById('btn-game-rules');
    if (btnGameRulesSim) {
        btnGameRulesSim.addEventListener('click', openGameRulesModal);
    }

    const btnToggleEventModal = document.getElementById('btn-toggle-event-modal');
    if (btnToggleEventModal) {
        btnToggleEventModal.addEventListener('click', () => {
            isEventModalEnabled = !isEventModalEnabled;
            updateGameRulesUI();
        });
    }

    const btnToggleSpecialAlliances = document.getElementById('btn-toggle-special-alliances');
    if (btnToggleSpecialAlliances) {
        btnToggleSpecialAlliances.addEventListener('click', () => {
            isSpecialAlliancesEnabled = !isSpecialAlliancesEnabled;
            updateGameRulesUI();
            if (!isSpecialAlliancesEnabled) {
                checkAndDissolveSpecialAlliances();
            }
        });
    }

    const btnToggleIslandDefense = document.getElementById('btn-toggle-island-defense');
    if (btnToggleIslandDefense) {
        btnToggleIslandDefense.addEventListener('click', () => {
            isIslandDefenseEnabled = !isIslandDefenseEnabled;
            updateGameRulesUI();
        });
    }

    const btnToggleIsolationism = document.getElementById('btn-toggle-isolationism');
    if (btnToggleIsolationism) {
        btnToggleIsolationism.addEventListener('click', () => {
            isIsolationismEnabled = !isIsolationismEnabled;
            updateGameRulesUI();
        });
    }

    const btnToggleLabelCameraFollow = document.getElementById('btn-toggle-label-camera-follow');
    if (btnToggleLabelCameraFollow) {
        btnToggleLabelCameraFollow.addEventListener('click', () => {
            isLabelCameraFollowEnabled = !isLabelCameraFollowEnabled;
            updateGameRulesUI();
        });
    }

    const btnToggleFixedProperNames = document.getElementById('btn-toggle-fixed-proper-names');
    if (btnToggleFixedProperNames) {
        btnToggleFixedProperNames.addEventListener('click', () => {
            isFixedProperNamesEnabled = !isFixedProperNamesEnabled;
            if (isFixedProperNamesEnabled && fixedProperNamePool.length === 0) captureFixedProperNamePool();
            if (isFixedProperNamesEnabled) ensureFixedProperNamePlaces();
            updateGameRulesUI();
        });
    }

    const nameInheritanceSlider = document.getElementById('name-inheritance-level');
    if (nameInheritanceSlider) {
        nameInheritanceSlider.addEventListener('input', (e) => {
            nameInheritanceLevel = clampNameInheritanceLevel(parseInt(e.target.value, 10));
            updateGameRulesUI();
        });
    }

    updateGameRulesUI();
}

function updateGameRulesUI() {
    const btnEventModal = document.getElementById('btn-toggle-event-modal');
    if (btnEventModal) {
        btnEventModal.innerText = isEventModalEnabled ? 'オン' : 'オフ';
        btnEventModal.style.background = isEventModalEnabled ? '#27ae60' : '#c0392b';
    }

    const btnSpecialAlliances = document.getElementById('btn-toggle-special-alliances');
    if (btnSpecialAlliances) {
        btnSpecialAlliances.innerText = isSpecialAlliancesEnabled ? 'オン' : 'オフ';
        btnSpecialAlliances.style.background = isSpecialAlliancesEnabled ? '#27ae60' : '#c0392b';
    }

    const btnIslandDefense = document.getElementById('btn-toggle-island-defense');
    if (btnIslandDefense) {
        btnIslandDefense.innerText = isIslandDefenseEnabled ? 'オン' : 'オフ';
        btnIslandDefense.style.background = isIslandDefenseEnabled ? '#27ae60' : '#c0392b';
    }

    const btnIsolationism = document.getElementById('btn-toggle-isolationism');
    if (btnIsolationism) {
        btnIsolationism.innerText = isIsolationismEnabled ? 'オン' : 'オフ';
        btnIsolationism.style.background = isIsolationismEnabled ? '#27ae60' : '#c0392b';
    }

    const btnFixedProperNames = document.getElementById('btn-toggle-fixed-proper-names');
    if (btnFixedProperNames) {
        btnFixedProperNames.innerText = isFixedProperNamesEnabled ? 'オン' : 'オフ';
        btnFixedProperNames.style.background = isFixedProperNamesEnabled ? '#27ae60' : '#c0392b';
    }

    const btnLabelCameraFollow = document.getElementById('btn-toggle-label-camera-follow');
    if (btnLabelCameraFollow) {
        btnLabelCameraFollow.innerText = isLabelCameraFollowEnabled ? 'オン' : 'オフ';
        btnLabelCameraFollow.style.background = isLabelCameraFollowEnabled ? '#27ae60' : '#c0392b';
    }

    const nameInheritanceSlider = document.getElementById('name-inheritance-level');
    if (nameInheritanceSlider) {
        nameInheritanceSlider.value = nameInheritanceLevel;
    }
    const nameInheritanceValue = document.getElementById('name-inheritance-value');
    if (nameInheritanceValue) {
        nameInheritanceValue.innerText = nameInheritanceLevel + '%';
    }
}

function checkAndDissolveSpecialAlliances() {
    if (!isSpecialAlliancesEnabled) {
        // Dissolve International
        if (internationalAllianceId !== -1) {
            const international = alliances.find(a => a.id === internationalAllianceId);
            if (international) {
                international.members.forEach(mId => {
                    const m = nations.find(nat => nat.id === mId);
                    if (m) {
                        m.allianceId = -1;
                        m.allies = [];
                    }
                });
                alliances = alliances.filter(a => a.id !== internationalAllianceId);
                log(`システムが無効化されたため、${international.name}は解散しました。`, "log-info");
            }
            internationalAllianceId = -1;
        }
        
        // Dissolve Allied Nations
        if (alliedNationsId !== -1) {
            const oldA = alliances.find(a => a.id === alliedNationsId);
            if (oldA) {
                oldA.members.forEach(mId => {
                    const m = nations.find(nat => nat.id === mId);
                    if (m) {
                        m.allianceId = -1;
                        m.allies = [];
                    }
                });
                alliances = alliances.filter(a => a.id !== alliedNationsId);
                log("システムが無効化されたため、連合国は解散しました。", "log-info");
            }
            alliedNationsId = -1;
        }
    }
}

function openRelationsModal() {
    if (selectedNationId === -1) return;
    const n = nations.find(nat => nat.id === selectedNationId);
    if (!n) return;

    const list = document.getElementById('relations-list');
    list.innerHTML = '';
    
    // Sort logic
    const targets = nations.filter(t => t.id !== n.id && !t.isDead);
    
    targets.sort((a, b) => {
        // Priority: War > Master > Puppet > Ally > Relation(Low->High)
        const aWar = n.atWarWith.includes(a.id) ? 1 : 0;
        const bWar = n.atWarWith.includes(b.id) ? 1 : 0;
        if (aWar !== bWar) return bWar - aWar;
        
        const aMaster = (n.isPuppet && n.masterId === a.id) ? 1 : 0;
        const bMaster = (n.isPuppet && n.masterId === b.id) ? 1 : 0;
        if (aMaster !== bMaster) return bMaster - aMaster;

        const aPuppet = (a.isPuppet && a.masterId === n.id) ? 1 : 0;
        const bPuppet = (b.isPuppet && b.masterId === n.id) ? 1 : 0;
        if (aPuppet !== bPuppet) return bPuppet - aPuppet;

        const aAlly = n.allies.includes(a.id) ? 1 : 0;
        const bAlly = n.allies.includes(b.id) ? 1 : 0;
        if (aAlly !== bAlly) return bAlly - aAlly;

        const aRel = n.relations[a.id] || 0;
        const bRel = n.relations[b.id] || 0;
        return aRel - bRel; // Low relations first
    });

    if (targets.length === 0) {
        list.innerHTML = '<div style="color:#aaa; text-align:center;">他国は存在しません。</div>';
        document.getElementById('relations-modal').style.display = 'block';
        return;
    }

    targets.forEach(t => {
        const item = document.createElement('div');
        item.style.marginBottom = "8px";
        item.style.padding = "8px";
        item.style.backgroundColor = "#333";
        item.style.borderRadius = "4px";
        item.style.display = "flex";
        item.style.alignItems = "center";
        item.style.justifyContent = "space-between";

        const relVal = Math.floor(n.relations[t.id] || 0);
        let statusText = "";
        let statusColor = "#ccc";
        let relColor = "#ccc";

        // Status Logic
        if (n.atWarWith.includes(t.id)) {
            statusText = "交戦中";
            statusColor = "#ff6b6b";
            item.style.border = "1px solid #e74c3c";
        } else if (n.isPuppet && n.masterId === t.id) {
            statusText = "宗主国";
            statusColor = "#f1c40f";
        } else if (t.isPuppet && t.masterId === n.id) {
            statusText = "傀儡国";
            statusColor = "#2ecc71";
        } else if (n.allies.includes(t.id)) {
            statusText = "同盟国";
            statusColor = "#00cec9";
            item.style.border = "1px solid #00cec9";
        } else {
            if (relVal >= 50) statusText = "友好";
            else if (relVal <= -50) statusText = "敵対";
            else statusText = "中立";
        }

        // Relation Color
        if (relVal > 0) relColor = `rgb(${255 - relVal*2.5}, 255, ${255 - relVal*2.5})`; // White to Green
        else relColor = `rgb(255, ${255 + relVal*2.5}, ${255 + relVal*2.5})`; // White to Red

        item.innerHTML = `
            <div style="flex: 1;">
                <div style="font-weight:bold; color:${safeColor(t.color)}; font-size:1.0em;">${escapeHtml(t.name)}</div>
                <div style="font-size:0.8em; color:#aaa;">GDP: ${formatNum(t.gdp)} | 軍事: ${formatNum(t.getMilitaryPower())}</div>
            </div>
            <div style="text-align:right;">
                <div style="font-weight:bold; color:${safeColor(statusColor, '#ccc')}; font-size:0.9em; margin-bottom:2px;">${escapeHtml(statusText)}</div>
                <div style="font-size:0.8em; color:${safeColor(relColor, '#ccc')}; background:#222; padding:2px 5px; border-radius:3px; display:inline-block; min-width:40px; text-align:center;">
                    ${relVal > 0 ? "+" : ""}${relVal}
                </div>
            </div>
        `;

        list.appendChild(item);
    });

    document.getElementById('relations-modal').style.display = 'block';
}

function openCommandAttackModal() {
    if (selectedNationId === -1) return;
    const attacker = nations.find(nat => nat.id === selectedNationId);
    if (!attacker || attacker.isDead) return;

    const targets = nations
        .filter(target => target.id !== attacker.id && !target.isDead && !attacker.atWarWith.includes(target.id))
        .sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    const select = document.getElementById('command-attack-target');
    select.innerHTML = '';
    targets.forEach(target => {
        const option = document.createElement('option');
        option.value = target.id;
        option.textContent = target.name;
        select.appendChild(option);
    });

    if (targets.length === 0) {
        log(`${attacker.name}が攻撃できる国はありません。`, "log-info");
        return;
    }
    document.getElementById('command-attack-description').textContent = `${attacker.name}に、どの国を攻撃させますか？`;
    document.getElementById('command-attack-modal').style.display = 'block';
}

function openRankingModal() {
    document.getElementById('ranking-modal').style.display = 'block';
    renderRankingContent();
}

function openAlliancesModal() {
    document.getElementById('alliances-modal').style.display = 'block';
    renderAlliancesContent();
}

// 同盟名の手動編集。空文字・長すぎる名前・他の同盟との重複は受け付けない。
// 改称後は customName を立てて拡大時の自動改称で上書きされないようにし、
// 略称・地図ラベルは新しい名前から生成し直す。名前自体は既存の
// セーブ形式（alliances[].name）にそのまま保存される。
const ALLIANCE_NAME_MAX_LENGTH = 60;
function renameAlliance(alliance, rawName) {
    if (!alliance) return '同盟が見つかりません';
    const name = String(rawName ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ');
    if (!name) return '名前を入力してください';
    if ([...name].length > ALLIANCE_NAME_MAX_LENGTH) return `名前は${ALLIANCE_NAME_MAX_LENGTH}文字以内にしてください`;
    if (name === alliance.name) return '';
    if (alliances.some(other => other.id !== alliance.id && other.name === name)) {
        return '同じ名前の同盟が既にあります';
    }
    const oldName = alliance.name;
    alliance.name = name;
    alliance.customName = true;
    alliance.labelUseFormal = null; // 正式名/略称の判定を新しい名前でやり直す
    alliance.addHistory(`同盟「${oldName}」は「${name}」に改称しました。`);
    log(`同盟改称: 「${oldName}」は「${name}」に改称されました。`, "log-peace");
    mapDirty = true;
    renderRevision++;
    return '';
}

function startAllianceNameEdit(alliance, header) {
    if (!header || header.querySelector('input')) return;
    header.innerHTML = '';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = alliance.name;
    input.maxLength = ALLIANCE_NAME_MAX_LENGTH;
    input.style.cssText = 'flex:1; min-width:0; font-size:0.9em;';
    const saveBtn = document.createElement('button');
    saveBtn.textContent = '保存';
    saveBtn.style.cssText = 'font-size:0.7em; width:auto; padding:2px 10px; margin:0;';
    const cancelBtn = document.createElement('button');
    cancelBtn.textContent = 'キャンセル';
    cancelBtn.style.cssText = 'font-size:0.7em; width:auto; padding:2px 10px; margin:0;';
    const error = document.createElement('span');
    error.style.cssText = 'font-size:0.7em; color:#ff6b6b; font-weight:normal;';
    const save = () => {
        const message = renameAlliance(alliance, input.value);
        if (message) { error.textContent = message; input.focus(); return; }
        renderAlliancesContent();
        updateNationPanel();
    };
    saveBtn.addEventListener('click', save);
    cancelBtn.addEventListener('click', () => renderAlliancesContent());
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save();
        else if (e.key === 'Escape') renderAlliancesContent();
        e.stopPropagation();
    });
    header.append(input, saveBtn, cancelBtn, error);
    input.focus();
    input.select();
}

function renderAlliancesContent() {
    const content = document.getElementById('alliances-content');
    content.innerHTML = '';

    const activePacts = partitionPacts.filter(p => p.status === 'ACTIVE' || p.status === 'FULFILLED');

    if (alliances.length === 0 && organizations.length === 0 && activePacts.length === 0) {
        content.innerHTML = '<div style="color:#aaa; text-align:center; padding:20px;">現在、有効な同盟、国際機関、または秘密分割協定はありません。</div>';
        return;
    }

    if (alliances.length > 0) {
        const allianceSection = document.createElement('div');
        allianceSection.innerHTML = '<h3 class="ranking-section-title">軍事同盟ブロック</h3>';
        alliances.forEach(a => {
            const stats = a.getStats();
            const div = document.createElement('div');
            div.className = 'panel';
            div.style.marginBottom = '10px';
            
            let memberNames = a.members.map(mId => {
                const n = nations.find(nat => nat.id === mId);
                return n ? `<span style="color:${safeColor(n.color)}">${escapeHtml(n.name)}</span>` : "不明";
            }).join(', ');

            div.innerHTML = `
                <div class="alliance-name-header" style="font-weight:bold; color:${safeColor(a.color)}; font-size:1.1em; border-bottom:1px solid #444; margin-bottom:5px; padding-bottom:3px; display:flex; align-items:center; gap:8px;"><span>${escapeHtml(a.name)}${allianceAbbreviation(a.name) !== a.name ? `（${escapeHtml(allianceAbbreviation(a.name))}）` : ''}</span></div>
                <div style="font-size:0.9em; margin-bottom:5px;"><b>加盟国:</b> ${memberNames}</div>
                <div style="font-size:0.8em; color:#ccc;">
                    総GDP: ${formatNum(stats.gdp)} | 総人口: ${formatNum(stats.pop)} | 推定総軍事力: ${formatNum(stats.military)}
                </div>
                <div style="margin-top:10px;">
                    <div style="font-size:0.8em; color:#aaa; margin-bottom:3px;">最近の動向:</div>
                    <div style="max-height:80px; overflow-y:auto; font-size:0.75em; background:rgba(0,0,0,0.3); padding:5px;">
                        ${a.history.slice(-5).reverse().map(h => `[Y${escapeHtml(h.year)}] ${escapeHtml(h.event)}`).join('<br>')}
                    </div>
                </div>
            `;
            const editBtn = document.createElement('button');
            editBtn.textContent = '編集';
            editBtn.title = '同盟名を編集';
            editBtn.style.cssText = 'font-size:0.7em; width:auto; padding:2px 10px; margin:0 0 0 auto; background:rgba(255,255,255,0.05); border-color:var(--border-color);';
            editBtn.addEventListener('click', () => startAllianceNameEdit(a, div.querySelector('.alliance-name-header')));
            div.querySelector('.alliance-name-header').appendChild(editBtn);
            allianceSection.appendChild(div);
        });
        content.appendChild(allianceSection);
    }

    if (organizations.length > 0) {
        const orgSection = document.createElement('div');
        orgSection.innerHTML = '<h3 class="ranking-section-title">国際機関</h3>';
        organizations.forEach(o => {
            const div = document.createElement('div');
            div.className = 'panel';
            div.style.marginBottom = '10px';

            let memberNames = o.members.map(mId => {
                const n = nations.find(nat => nat.id === mId);
                return n ? `<span style="color:${safeColor(n.color)}">${escapeHtml(n.name)}</span>` : "不明";
            }).join(', ');

            div.innerHTML = `
                <div style="font-weight:bold; color:#4db8ff; font-size:1.1em; border-bottom:1px solid #444; margin-bottom:5px; padding-bottom:3px;">${escapeHtml(o.name)}</div>
                <div style="font-size:0.9em; margin-bottom:5px;"><b>加盟国 (${o.members.length}カ国):</b> ${memberNames}</div>
                <div style="font-size:0.8em; color:#ccc;">
                    目的: ${escapeHtml(getOrganizationPurpose(o))}
                </div>
            `;
            orgSection.appendChild(div);
        });
        content.appendChild(orgSection);
    }

    if (activePacts.length > 0) {
        const pactSection = document.createElement('div');
        pactSection.innerHTML = '<h3 class="ranking-section-title">秘密分割協定</h3>';
        activePacts.slice(-5).reverse().forEach(p => {
            const inv1 = nations.find(n => n.id === p.invader1Id);
            const inv2 = nations.find(n => n.id === p.invader2Id);
            const target = nations.find(n => n.id === p.targetId);

            const inv1Name = inv1 ? `<span style="color:${safeColor(inv1.color)}">${escapeHtml(inv1.name)}</span>` : "不明";
            const inv2Name = inv2 ? `<span style="color:${safeColor(inv2.color)}">${escapeHtml(inv2.name)}</span>` : "不明";
            const targetName = target ? `<span style="color:${safeColor(target.color)}">${escapeHtml(target.name)}</span>` : "不明";

            const statusText = p.status === 'ACTIVE' 
                ? '<span style="color:#ff3b30;">[共同侵攻進行中]</span>' 
                : '<span style="color:#2ecc71;">[分割併合完了]</span>';

            const div = document.createElement('div');
            div.className = 'panel';
            div.style.marginBottom = '10px';

            div.innerHTML = `
                <div style="font-weight:bold; color:#e67e22; font-size:1.05em; border-bottom:1px solid #444; margin-bottom:5px; padding-bottom:3px; display:flex; justify-content:space-between;">
                    <span>${escapeHtml(p.name)}</span>
                    <span>${statusText}</span>
                </div>
                <div style="font-size:0.85em; margin-bottom:3px;"><b>当事国 (侵攻陣営):</b> ${inv1Name} & ${inv2Name}</div>
                <div style="font-size:0.85em; margin-bottom:3px;"><b>標的国:</b> ${targetName}</div>
                <div style="font-size:0.75em; color:#aaa;">締結年: 第${escapeHtml(p.signedYear)}年</div>
            `;
            pactSection.appendChild(div);
        });
        content.appendChild(pactSection);
    }
}

function getOrganizationPurpose(org) {
    if (org.name === UNITED_NATIONS_NAME) return "国際協調の象徴（ゲーム上の特別効果なし）";
    if (org.name === "世界貿易機構") return "経済協力・関税撤廃";
    return "科学技術の共有と発展";
}

function renderRankingContent() {
    const content = document.getElementById('ranking-content');
    // Save scroll position
    const modal = document.getElementById('ranking-modal');
    const scrollTop = modal ? modal.scrollTop : 0;

    content.innerHTML = '';

    // Prepare Ranking Data (Aggregate Puppets)
    const rankingData = [];
    const activeNations = nations.filter(n => !n.isDead);

    // 1. Initialize with independent nations
    activeNations.forEach(n => {
        if (!n.isPuppet) {
            rankingData.push({
                id: n.id,
                name: n.name,
                color: n.color,
                gdp: n.gdp,
                pop: n.pop,
                military: n.getMilitaryPower(),
                tiles: n.tiles.length,
                isBloc: false
            });
        }
    });

    // 2. Add puppet stats to masters
    activeNations.forEach(n => {
        if (n.isPuppet && n.masterId !== -1) {
            const masterData = rankingData.find(d => d.id === n.masterId);
            if (masterData) {
                masterData.gdp += n.gdp;
                masterData.pop += n.pop;
                masterData.military += n.getMilitaryPower();
                masterData.tiles += n.tiles.length;
                masterData.isBloc = true;
            }
        }
    });

    // 3. Update names and calculate score
    rankingData.forEach(d => {
        if (d.isBloc) {
            d.name = `${d.name}(${d.name}圏)`;
        }
        d.score = Math.floor(d.gdp + (d.pop / 100) + (d.military * 10) + (d.tiles * 50));
    });

    const createTable = (title, list, valueFn, formatFn) => {
        const section = document.createElement('div');
        section.innerHTML = `<h3 class="ranking-section-title">${escapeHtml(title)}</h3>`;
        
        const table = document.createElement('table');
        table.className = 'ranking-table';
        
        // Header
        const thead = document.createElement('thead');
        thead.innerHTML = `<tr><th style="width:30px">#</th><th>国家名</th><th style="width: 40%;"></th><th style="text-align:right;">${escapeHtml(title.split(' ')[0])}</th></tr>`;
        table.appendChild(thead);
        
        // Body
        const tbody = document.createElement('tbody');
        // list is already processed rankingData
        const sorted = list.slice().sort((a, b) => valueFn(b) - valueFn(a)).slice(0, 10);
        
        const maxVal = sorted.length > 0 ? valueFn(sorted[0]) : 1;

        sorted.forEach((d, index) => {
            const tr = document.createElement('tr');
            const val = valueFn(d);
            const percent = Number.isFinite(val / maxVal) ? Math.min(100, Math.max(0, (val / maxVal) * 100)) : 0;
            tr.innerHTML = `
                <td>${index + 1}</td>
                <td style="color:${safeColor(d.color)}; font-weight:bold;">${escapeHtml(d.name)}</td>
                <td>
                    <div class="rank-bar-container">
                        <div class="rank-bar" style="width: ${percent}%; background-color: ${safeColor(d.color)};"></div>
                    </div>
                </td>
                <td style="text-align:right;">${escapeHtml(formatFn ? formatFn(val) : val)}</td>
            `;
            tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        section.appendChild(table);
        return section;
    };

    // 0. Total Score
    content.appendChild(createTable('総合国力スコア', rankingData, d => d.score, val => formatNum(val)));

    // 1. GDP
    content.appendChild(createTable('GDP (経済力)', rankingData, d => d.gdp, val => formatNum(val)));
    
    // 2. Population
    content.appendChild(createTable('人口', rankingData, d => d.pop, val => formatNum(val)));
    
    // 3. Military Power
    content.appendChild(createTable('軍事力 (推定)', rankingData, d => Math.floor(d.military), val => formatNum(val)));
    
    // 4. Territory (Tiles)
    content.appendChild(createTable('領土面積 (タイル数)', rankingData, d => d.tiles, val => val));

    // Restore scroll position
    if (modal) modal.scrollTop = scrollTop;
}

/**
 * 描画モードの処理
 */
function handleDraw(e) {
    if (!mousePressed || (!isDrawing && !isTerrainEditMode)) return;
    
    const {x, y} = getGridPos(e);

    if (x >= 0 && x < width && y >= 0 && y < height) {
        const targetType = (e.type.startsWith('touch') || mouseButton === 0) ? currentBrush : (currentBrush === 1 ? 0 : 1);
        
        if (isFillMode) {
            // 塗りつぶし（クリックした瞬間のみ実行したいが、mousedownでも呼ばれるのでOK）
            // mousemove中に塗りつぶしを連打すると重いので、mousedownの時だけにする工夫が必要
            if (e.type === 'mousedown' || e.type === 'touchstart') {
                floodFill(x, y, targetType);
            }
        } else {
            // ブラシサイズ（少し太く）
            for(let dy=-1; dy<=1; dy++){
                for(let dx=-1; dx<=1; dx++){
                    const nx = x+dx;
                    const ny = y+dy;
                    if(nx>=0 && nx<width && ny>=0 && ny<height){
                        const idx = ny * width + nx;
                        applyTileChange(idx, targetType);
                    }
                }
            }
        }
    }
}

// 軍事密度の拡散係数（半径3、従来式 max(0, 1 - dist/4)）の事前計算表。
const MILITARY_DIFFUSION = [];
for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
        const falloff = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 4);
        if (falloff > 0) MILITARY_DIFFUSION.push([dx, dy, falloff]);
    }
}
let militaryTargetGrid = null;
let militaryPositiveBuffer = null;
// buf[0..count) の k 番目（0始まり）に小さい値を返す。全体ソートの代わり。
function kthSmallestValue(buf, count, k) {
    let lo = 0, hi = count - 1;
    while (lo < hi) {
        const pivot = buf[(lo + hi) >> 1];
        let i = lo, j = hi;
        while (i <= j) {
            while (buf[i] < pivot) i++;
            while (buf[j] > pivot) j--;
            if (i <= j) {
                const tmp = buf[i]; buf[i] = buf[j]; buf[j] = tmp;
                i++; j--;
            }
        }
        if (k <= j) hi = j;
        else if (k >= i) lo = i;
        else break;
    }
    return buf[k];
}

function updateMilitaryGrid() {
    // ターゲット密度マップの作成（バッファは毎年確保せず使い回す）
    const gridSize = width * height;
    if (!militaryTargetGrid || militaryTargetGrid.length !== gridSize) {
        militaryTargetGrid = new Float64Array(gridSize);
        militaryPositiveBuffer = new Float64Array(gridSize);
    }
    const targetGrid = militaryTargetGrid;
    targetGrid.fill(0);

    nations.forEach(n => {
        if (n.isDead) return;

        // 軍事力に応じた総軍事ポイント
        let totalMilPoints = n.getMilitaryPower() / 1000; // スケール調整
        if (totalMilPoints <= 0) return;

        // 重点地区の特定（オブジェクト配列ではなく平行配列で持つ）
        const hotIdx = [];
        const hotWeight = [];
        const warSet = n.atWarWith.length > 0 ? new Set(n.atWarWith) : null;

        // 1. 最前線 (交戦中の国と接しているタイル)
        if (warSet) {
            n.tiles.forEach(tIdx => {
                const cx = tIdx % width;
                const cy = Math.floor(tIdx / width);
                let isFrontline = false;
                if (cy + 1 < height && warSet.has(ownerGrid[tIdx + width])) isFrontline = true;
                else if (cy > 0 && warSet.has(ownerGrid[tIdx - width])) isFrontline = true;
                else if (cx + 1 < width && warSet.has(ownerGrid[tIdx + 1])) isFrontline = true;
                else if (cx > 0 && warSet.has(ownerGrid[tIdx - 1])) isFrontline = true;
                if (isFrontline) {
                    hotIdx.push(tIdx);
                    hotWeight.push(10);
                }
            });
        }

        // 2. 都市 (防衛拠点)
        n.cities.forEach((city, idx) => {
            hotIdx.push(city.tileIdx);
            hotWeight.push(idx === 0 ? 15 : 5);
        });

        // 孤立主義国は海外領土より本土所在島の防衛を優先する。
        if (isDefensiveNation(n)) {
            const homeIsland = getHomeIslandTiles(n);
            if (homeIsland.size > 0) {
                const capitalTile = n.cities.length > 0 ? n.cities[0].tileIdx : -1;
                if (capitalTile >= 0 && homeIsland.has(capitalTile)) {
                    hotIdx.push(capitalTile);
                    hotWeight.push(45);
                }
                homeIsland.forEach(tIdx => {
                    const cx = tIdx % width;
                    const cy = Math.floor(tIdx / width);
                    let enemyAtBorder = false;
                    if (warSet) {
                        if (cy + 1 < height) { const o = ownerGrid[tIdx + width]; if (o !== n.id && warSet.has(o)) enemyAtBorder = true; }
                        if (!enemyAtBorder && cy > 0) { const o = ownerGrid[tIdx - width]; if (o !== n.id && warSet.has(o)) enemyAtBorder = true; }
                        if (!enemyAtBorder && cx + 1 < width) { const o = ownerGrid[tIdx + 1]; if (o !== n.id && warSet.has(o)) enemyAtBorder = true; }
                        if (!enemyAtBorder && cx > 0) { const o = ownerGrid[tIdx - 1]; if (o !== n.id && warSet.has(o)) enemyAtBorder = true; }
                    }
                    if (enemyAtBorder) {
                        hotIdx.push(tIdx);
                        hotWeight.push(35);
                    }
                });
            }
        }

        // 重点地区がない場合は首都またはランダムな領土を拠点にする
        if (hotIdx.length === 0) {
            if (n.cities.length > 0) {
                hotIdx.push(n.cities[0].tileIdx);
                hotWeight.push(1);
            } else if (n.tiles.length > 0) {
                hotIdx.push(n.tiles[Math.floor(Math.random() * n.tiles.length)]);
                hotWeight.push(1);
            }
        }

        // ポイントの配分
        let totalWeight = 0;
        for (const w of hotWeight) totalWeight += w;
        for (let h = 0; h < hotIdx.length; h++) {
            const points = (hotWeight[h] / totalWeight) * totalMilPoints;
            // 周囲に拡散
            const cx = hotIdx[h] % width;
            const cy = Math.floor(hotIdx[h] / width);
            for (const [dx, dy, falloff] of MILITARY_DIFFUSION) {
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                    targetGrid[ny * width + nx] += points * falloff;
                }
            }
        }
    });

    // 絶対値ではなく、現在の世界内での相対分布に正規化する。
    // 後半に軍事力がインフレしても、上位約10%だけが最も濃く表示される。
    // 基準値は従来のソート済み配列の同じ位置の値（クイックセレクトで取得）。
    let positiveCount = 0;
    for (let i = 0; i < gridSize; i++) {
        if (targetGrid[i] > 0) militaryPositiveBuffer[positiveCount++] = targetGrid[i];
    }
    if (positiveCount > 0) {
        const referenceIndex = Math.min(
            positiveCount - 1,
            Math.max(0, Math.floor(positiveCount * 0.9))
        );
        const relativeReference = Math.max(
            kthSmallestValue(militaryPositiveBuffer, positiveCount, referenceIndex), 0.0001);
        for (let i = 0; i < gridSize; i++) {
            targetGrid[i] = Math.min(1, targetGrid[i] / relativeReference);
        }
    }

    // 現在のグリッドをターゲットへ近づける (スムーズな移動)
    const smoothLength = Math.min(militaryGrid.length, gridSize);
    for (let i = 0; i < smoothLength; i++) {
        const current = militaryGrid[i];
        const target = targetGrid[i];
        // 変化速度
        militaryGrid[i] = current + (target - current) * 0.1;
        // 減衰 (所有者がいない場合など)
        if (ownerGrid[i] === -1) {
            militaryGrid[i] *= 0.9;
        }
        if (militaryGrid[i] < 0.01) militaryGrid[i] = 0;
    }
}

function floodFill(startX, startY, newType) {
    const oldType = grid[startY * width + startX];
    if (oldType === newType) return;

    const stack = [[startX, startY]];
    while (stack.length > 0) {
        const [x, y] = stack.pop();
        const idx = y * width + x;

        if (grid[idx] === oldType) {
            applyTileChange(idx, newType);

            if (x > 0) stack.push([x - 1, y]);
            if (x < width - 1) stack.push([x + 1, y]);
            if (y > 0) stack.push([x, y - 1]);
            if (y < height - 1) stack.push([x, y + 1]);
        }
    }
}

/**
 * 選択とホバー
 */
function handleSelect(e) {
    if (isDrawing || isTerrainEditMode) return;
    const {x, y} = getGridPos(e);
    if (x >= 0 && x < width && y >= 0 && y < height) {
        const idx = y * width + x;
        const owner = ownerGrid[idx];
        if (owner !== -1) {
            selectedNationId = owner;
            updateNationPanel();
            document.getElementById('nation-panel').style.display = 'block';
        } else {
            document.getElementById('nation-panel').style.display = 'none';
            selectedNationId = -1;
        }
    }
}

function handleHover(e) {
    const hoverInfo = document.getElementById('hover-info');
    if (isDrawing || isTerrainEditMode) {
        hoverInfo.style.display = 'none';
        return;
    }
    
    const {x, y} = getGridPos(e);
    if (x >= 0 && x < width && y >= 0 && y < height) {
        const idx = y * width + x;
        const owner = ownerGrid[idx];
        const climate = CLIMATE_INFO[climateGrid[idx]] || CLIMATE_INFO[0];
        const wrapperRect = document.getElementById('canvas-wrapper').getBoundingClientRect();
        const clientX = e.clientX !== undefined ? e.clientX : (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
        const clientY = e.clientY !== undefined ? e.clientY : (e.touches && e.touches[0] ? e.touches[0].clientY : 0);
        const tooltipX = clientX - wrapperRect.left + 10;
        const tooltipY = clientY - wrapperRect.top + 10;
        if (owner !== -1) {
            const n = nations.find(nat => nat.id === owner);
            if(n) {
                hoverInfo.style.display = 'block';
                hoverInfo.style.left = tooltipX + 'px';
                hoverInfo.style.top = tooltipY + 'px';
                hoverInfo.innerHTML = `<b>${escapeHtml(n.name)}</b><br>人口: ${escapeHtml(formatNum(n.pop))}<br>気候: ${escapeHtml(climate.name)}`;
                return;
            }
        }
        if (mapMode === 'climate' && climate) {
            hoverInfo.style.display = 'block';
            hoverInfo.style.left = tooltipX + 'px';
            hoverInfo.style.top = tooltipY + 'px';
            hoverInfo.innerHTML = `<b>${escapeHtml(climate.name)}</b><br>標高: ${Math.round((elevationGrid[idx] || 0) * 100)}%`;
            return;
        }
    }
    hoverInfo.style.display = 'none';
}

function applyTileChange(idx, targetType) {
    const oldType = grid[idx];
    if (oldType === targetType) return;

    grid[idx] = targetType;
    invalidateTerrainCaches();
    mapDirty = true;
    renderRevision++;

    // Handle terrain change logic during simulation (or any time owner exists)
    if (targetType === 0) { // To Water
        const ownerId = ownerGrid[idx];
        if (ownerId !== -1) {
            const nation = nations.find(n => n.id === ownerId);
            if (nation) {
                // Remove from tiles array
                nation.tiles = nation.tiles.filter(t => t !== idx);
                // Remove city if exists on this tile
                nation.cities = nation.cities.filter(c => c.tileIdx !== idx);
            }
            ownerGrid[idx] = -1;
        }
        elevationGrid[idx] = 0;
        militaryGrid[idx] = 0;
    } else if (oldType === 0) { // From Water to Land/Mountain/River
        elevationGrid[idx] = 0.5;
    }
}

function getGridPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.clientX !== undefined ? e.clientX : 
                    (e.touches && e.touches[0] ? e.touches[0].clientX : 
                    (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : 0));
    const clientY = e.clientY !== undefined ? e.clientY : 
                    (e.touches && e.touches[0] ? e.touches[0].clientY : 
                    (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : 0));
    
    const relX = clientX - rect.left - rect.width/2;
    const relY = clientY - rect.top - rect.height/2;
    
    const unpannedX = relX - panX;
    const unpannedY = relY - panY;
    
    const scaledX = unpannedX / (mapScale * zoomLevel);
    const scaledY = unpannedY / (mapScale * zoomLevel);

    // 回転変換の逆変換（renderMap の順変換と対）。
    const rot = mapRotationTransform();
    const worldX = rot.cos * scaledX + rot.sin * scaledY;
    const worldY = -rot.sin * scaledX + rot.cos * scaledY;

    const x = Math.floor((worldX + (width*TILE_SIZE)/2) / TILE_SIZE);
    const y = Math.floor((worldY + (height*TILE_SIZE)/2) / TILE_SIZE);
    return {x, y};
}

/**
 * ワールド生成ロジック
 */
function generateWorld() {
    isDrawing = false;
    isTerrainEditMode = false;
    document.getElementById('btn-terrain-edit').innerText = '🛠 地形編集: オフ';
    document.getElementById('btn-terrain-edit').style.background = '#d35400';
    document.getElementById('sim-edit-tools').style.display = 'none';

    document.getElementById('menu-panel').style.display = 'none';
    document.getElementById('sim-panel').style.display = 'block';

    activeScenario = currentScenario;
    worldSeed = generateWorldSeed();
    worldStats = freshWorldStats(worldSeed, year);
    isDemocracyAwakened = (activeScenario === 'TOTALLER_KRIEG' || activeScenario === 'GRACEFUL_US' || activeScenario === 'MEGA_NATIONS');
    isSocialismSprouted = (activeScenario === 'TOTALLER_KRIEG' || activeScenario === 'GRACEFUL_US' || activeScenario === 'MEGA_NATIONS');

    // 1. 地形・気候生成 (山と川を含む)
    generateTerrainFeatures();
    invalidateTerrainCaches();
    allianceSnapshot = null;

    // 2. 国家生成
    spawnNations();
    if (isFixedProperNamesEnabled) captureFixedProperNamePool();
    
    // 3. 大陸情報の更新
    updateContinents();

    renderRevision++;
    log("世界が生成されました。歴史が始まります。", "log-info");
}

function generateTerrainFeatures() {
    // 1. 標高マップの生成 (距離 + ノイズ)
    let distMap = new Array(width * height).fill(width * height);
    
    // パス1: 左上から右下へ
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let idx = y * width + x;
            if (grid[idx] === 0) {
                distMap[idx] = 0;
            } else {
                let left = (x > 0) ? distMap[idx - 1] : width * height;
                let top = (y > 0) ? distMap[idx - width] : width * height;
                distMap[idx] = Math.min(distMap[idx], Math.min(left, top) + 1);
            }
        }
    }
    // パス2: 右下から左上へ
    for (let y = height - 1; y >= 0; y--) {
        for (let x = width - 1; x >= 0; x--) {
            let idx = y * width + x;
            if (grid[idx] !== 0) {
                let right = (x < width - 1) ? distMap[idx + 1] : width * height;
                let bottom = (y < height - 1) ? distMap[idx + width] : width * height;
                distMap[idx] = Math.min(distMap[idx], Math.min(right, bottom) + 1);
            }
        }
    }

    let maxDist = 0;
    for(let i=0; i<width*height; i++) if(distMap[i] > maxDist) maxDist = distMap[i];
    if(maxDist === 0) maxDist = 1;

    // 低周波の大地形に、中周波の起伏と尾根ノイズを重ねる。
    // これにより、単純な円錐状の島ではなく、盆地・高原・連続した山脈が生まれる。
    const noiseScale = 0.035;
    const detailScale = 0.095;
    const seedX = Math.random() * 1000;
    const seedY = Math.random() * 1000;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (grid[idx] === 0) {
                elevationGrid[idx] = 0;
            } else {
                const base = Math.pow(distMap[idx] / maxDist, 0.72);
                const broad = fbm(x * noiseScale + seedX, y * noiseScale + seedY, 4);
                const detail = fbm(x * detailScale + seedX * 1.7, y * detailScale + seedY * 1.7, 3);
                const ridgeNoise = noise2D(x * 0.022 + seedX * 0.3, y * 0.022 + seedY * 0.3);
                const ridge = 1 - Math.abs(ridgeNoise * 2 - 1);
                const regional = 0.78 + 0.22 * noise2D(x * 0.012 + seedX, y * 0.012 + seedY);
                elevationGrid[idx] = clamp((base * 0.34 + broad * 0.30 + detail * 0.16 + ridge * 0.20) * regional, 0, 1);
            }
        }
    }

    // 2. 山脈の生成 (高標高地点)
    // 標高の上位X%を山にする
    let landIndices = [];
    for(let i=0; i<width*height; i++) if(grid[i] !== 0) landIndices.push(i);
    landIndices.sort((a,b) => elevationGrid[b] - elevationGrid[a]);
    
    // 上位8%を山岳にする。標高ノイズが連続しているため、孤立した点ではなく山脈になりやすい。
    const mountainCount = Math.floor(landIndices.length * 0.08);
    for(let i=0; i<mountainCount; i++) {
        grid[landIndices[i]] = 2; // Mountain
    }

    // 3. 河川の生成 (水理侵食シミュレーション)
    let flowMap = new Array(width * height).fill(0);
    const drops = Math.floor(landIndices.length * 2.0); // Raindrops

    for (let i = 0; i < drops; i++) {
        // Random start point (weighted by elevation?) or just random land
        // Higher elevation is more likely to start a river
        let startIdx = landIndices[Math.floor(Math.random() * (landIndices.length / 2))]; // Top 50% elevation
        
        let cx = startIdx % width;
        let cy = Math.floor(startIdx / width);
        let currIdx = startIdx;
        let path = [];
        
        while (true) {
            path.push(currIdx);
            flowMap[currIdx]++;
            
            // Find lowest neighbor
            let lowestIdx = -1;
            let minH = elevationGrid[currIdx];
            
            // 8 neighbors for better flow
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    const nx = cx + dx;
                    const ny = cy + dy;
                    if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                        const nIdx = ny * width + nx;
                        // Determine height: if water, height is -1 (flows into sea)
                        let h = (grid[nIdx] === 0) ? -1 : elevationGrid[nIdx];
                        
                        if (h < minH) {
                            minH = h;
                            lowestIdx = nIdx;
                        }
                    }
                }
            }
            
            if (lowestIdx === -1) {
                // Local minimum (lake?), stop
                break;
            }
            
            if (grid[lowestIdx] === 0) {
                // Reached sea
                break; 
            }
            
            currIdx = lowestIdx;
            cx = currIdx % width;
            cy = Math.floor(currIdx / width);
            
            if (path.length > 200) break; // Infinite loop safety
        }
    }

    // Assign Rivers based on flow
    // Normalize flow?
    // Thresholds:
    // Flow > 20 -> Major River
    // Flow > 5 -> River
    
    // Scale thresholds by map size/raindrops
    // Average flow?
    
    for (let i = 0; i < width * height; i++) {
        if (grid[i] === 0 || grid[i] === 2) continue; // Skip water and mountains (mountains can have rivers start, but usually stay mountains)
        
        if (flowMap[i] > Math.max(90, landIndices.length * 0.004)) {
            grid[i] = 4; // Major River
        } else if (flowMap[i] > Math.max(12, landIndices.length * 0.0008)) {
            grid[i] = 3; // River
        }
    }

    generateClimateMap();
}

function generateClimateMap() {
    climateGrid = new Array(width * height).fill(0);
    const moistureSeedX = Math.random() * 1000;
    const moistureSeedY = Math.random() * 1000;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            if (grid[idx] === 0) continue;

            const latitude = Math.abs((y / Math.max(1, height - 1)) * 2 - 1);
            const temperature = clamp(1 - latitude - (elevationGrid[idx] || 0) * 0.42, 0, 1);
            let coast = 0;
            for (let dy = -2; dy <= 2; dy++) {
                for (let dx = -2; dx <= 2; dx++) {
                    const nx = x + dx, ny = y + dy;
                    if (nx >= 0 && nx < width && ny >= 0 && ny < height && grid[ny * width + nx] === 0) {
                        coast = Math.max(coast, 1 - (Math.abs(dx) + Math.abs(dy)) / 5);
                    }
                }
            }
            const moistureNoise = fbm(x * 0.045 + moistureSeedX, y * 0.045 + moistureSeedY, 4);
            const moisture = clamp(moistureNoise * 0.58 + coast * 0.28 + (grid[idx] >= 3 ? 0.18 : 0), 0, 1);

            if (grid[idx] === 2 || (elevationGrid[idx] || 0) > 0.86) climateGrid[idx] = 6;
            else if (temperature < 0.16) climateGrid[idx] = 5;
            else if (temperature < 0.35) climateGrid[idx] = 4;
            else if (temperature > 0.68 && moisture < 0.30) climateGrid[idx] = 2;
            else if (temperature > 0.62) climateGrid[idx] = 1;
            else climateGrid[idx] = 3;
        }
    }
}

/**
 * 同盟クラス
 */
class Alliance {
    constructor(id, name, leaderId, color) {
        this.id = id;
        this.name = name;
        this.leaderId = leaderId;
        this.members = [leaderId];
        this.color = color || `hsl(${Math.random()*360}, 80%, 60%)`;
        this.history = [];
        this.visualCentroid = {x: 0, y: 0};
        this.visualAngle = 0;
        this.largestComponentSize = 0;
        this.visualLabelSpan = 0;
        this.labelUseFormal = null;
        this.customName = false; // ユーザーが手動で改称した同盟は自動改称しない
        this.addHistory(`同盟「${name}」が結成されました。`);
    }

    addHistory(event) {
        pushCappedHistory(this.history, { year: year, event: event });
    }

    updateCentroid() {
        // メンバー国のタイルをスタンプで印付けし、最大連結成分を求める。
        // 走査順（メンバー順→タイル順）と近傍の順序は従来通りで、
        // 同点の成分の選び方も変わらない。Set・配列連結の確保を避ける。
        const nationsById = {};
        nations.forEach(n => { nationsById[n.id] = n; });
        const stamp = nextCentroidStamp();
        let totalTiles = 0;
        for (const mId of this.members) {
            const n = nationsById[mId];
            if (n && !n.isDead) {
                for (const t of n.tiles) {
                    if (t >= 0 && t < centroidMemberStamp.length) {
                        centroidMemberStamp[t] = stamp;
                    }
                    totalTiles++;
                }
            }
        }

        if (totalTiles === 0) {
            this.visualCentroid = {x: 0, y: 0};
            this.visualAngle = 0;
            this.largestComponentSize = 0;
            this.visualLabelSpan = 0;
            return;
        }

        let largestComponent = [];
        const stack = [];
        const component = [];
        for (const mId of this.members) {
            const n = nationsById[mId];
            if (!n || n.isDead) continue;
            for (const startIdx of n.tiles) {
                if (startIdx < 0 || startIdx >= centroidVisitedStamp.length) continue;
                if (centroidVisitedStamp[startIdx] === stamp) continue;
                component.length = 0;
                stack.length = 0;
                stack.push(startIdx);
                centroidVisitedStamp[startIdx] = stamp;
                while (stack.length > 0) {
                    const currIdx = stack.pop();
                    component.push(currIdx);
                    const cx = currIdx % width, cy = Math.floor(currIdx / width);
                    if (cy + 1 < height) {
                        const nIdx = currIdx + width;
                        if (centroidMemberStamp[nIdx] === stamp
                                && centroidVisitedStamp[nIdx] !== stamp) {
                            centroidVisitedStamp[nIdx] = stamp;
                            stack.push(nIdx);
                        }
                    }
                    if (cy > 0) {
                        const nIdx = currIdx - width;
                        if (centroidMemberStamp[nIdx] === stamp
                                && centroidVisitedStamp[nIdx] !== stamp) {
                            centroidVisitedStamp[nIdx] = stamp;
                            stack.push(nIdx);
                        }
                    }
                    if (cx + 1 < width) {
                        const nIdx = currIdx + 1;
                        if (centroidMemberStamp[nIdx] === stamp
                                && centroidVisitedStamp[nIdx] !== stamp) {
                            centroidVisitedStamp[nIdx] = stamp;
                            stack.push(nIdx);
                        }
                    }
                    if (cx > 0) {
                        const nIdx = currIdx - 1;
                        if (centroidMemberStamp[nIdx] === stamp
                                && centroidVisitedStamp[nIdx] !== stamp) {
                            centroidVisitedStamp[nIdx] = stamp;
                            stack.push(nIdx);
                        }
                    }
                }
                if (component.length > largestComponent.length) {
                    largestComponent = component.slice();
                }
            }
        }

        this.largestComponentSize = largestComponent.length;
        if (largestComponent.length > 0) {
            let vSumX = 0, vSumY = 0;
            for (const idx of largestComponent) {
                vSumX += idx % width; vSumY += Math.floor(idx / width);
            }
            this.visualCentroid.x = vSumX / largestComponent.length;
            this.visualCentroid.y = vSumY / largestComponent.length;
            let varX = 0, varY = 0, covXY = 0;
            for (const idx of largestComponent) {
                const x = idx % width, y = Math.floor(idx / width);
                const dx = x - this.visualCentroid.x, dy = y - this.visualCentroid.y;
                varX += dx * dx; varY += dy * dy; covXY += dx * dy;
            }
            let angle = 0.5 * Math.atan2(2 * covXY, varX - varY);
            const maxRad = 70 * Math.PI / 180;
            this.visualAngle = Math.max(-maxRad, Math.min(maxRad, angle));
            // ラベル方向（visualAngle）への射影で、重心を中心に
            // 領土内に収まる幅（タイル数）を求める。同盟名ラベルが
            // 正式名で収まるか略称にするかの判定に使う。
            const cosA = Math.cos(this.visualAngle);
            const sinA = Math.sin(this.visualAngle);
            let minProj = Infinity, maxProj = -Infinity;
            for (const idx of largestComponent) {
                const dx = (idx % width) - this.visualCentroid.x;
                const dy = Math.floor(idx / width) - this.visualCentroid.y;
                const proj = dx * cosA + dy * sinA;
                if (proj < minProj) minProj = proj;
                if (proj > maxProj) maxProj = proj;
            }
            this.visualLabelSpan = Math.max(0, 2 * Math.min(-minProj, maxProj));
        }
    }

    getStats() {
        let totalGdp = 0;
        let totalPop = 0;
        let totalMil = 0;
        this.members.forEach(mId => {
            const m = nations.find(n => n.id === mId);
            if (m && !m.isDead) {
                totalGdp += m.gdp;
                totalPop += m.pop;
                totalMil += m.getMilitaryPower();
            }
        });
        return { gdp: totalGdp, pop: totalPop, military: totalMil };
    }
}

/**
 * 国際機関クラス
 */
class InternationalOrganization {
    constructor(id, name) {
        this.id = id;
        this.name = name;
        this.members = []; // Array of nation IDs
    }
}

/**
 * 都市クラス
 */
class City {
    constructor(name, tileIdx, nationId) {
        this.name = name;
        this.tileIdx = tileIdx;
        this.nationId = nationId;
        this.unrest = 0;
        this.partySupport = {}; // { "PartyName": 0-100 }
    }
}

/**
 * 国家クラス
 */
// 島国判定のキャッシュ。判定は自国タイル全走査＋Set確保を伴い、
// 国力計算（getMilitaryPower/getNavalPower）のたびに呼ばれていた。
// 年内は領土が変わっても判定を固定し（年1回判定）、地形編集・生成・
// ロードで地形世代が変わったときだけ再判定する。WeakMap なので
// セーブデータには混ざらない。
const islandNationCache = new WeakMap();

class Nation {
    constructor(id, x, y) {
        this.id = (id !== undefined) ? id : nationIdCounter++;
        this.color = `hsl(${Math.random()*360}, 70%, 50%)`;
        this.cultureType = Math.random() < 0.15 ? 'KANJI' : 'ALPHABET';
        // 立地が分かっている建国では、その土地の前身・地形・地域の系統を名前に反映する。
        this.baseName = (x !== undefined && y !== undefined)
            ? generateLocationBaseName(this, y * width + x)
            : this.generateBaseName();
        this.regimeNumber = 1;
        this.religion = RELIGIONS[Math.floor(Math.random() * RELIGIONS.length)];
        
        // Stats
        this.pop = 1000 + Math.floor(Math.random() * 5000);
        this.gdp = 100 + Math.floor(Math.random() * 900); // 1人あたりではない、国力ベース
        this.industry = 10 + Math.floor(Math.random() * 50);
        this.tech = 0; // Index of TECH_LEVELS
        
        // Politics
        const system = generatePoliticalSystem(this.tech);
        this.sysBroad = system.sysBroad;
        this.sysDetailed = system.sysDetailed;
        this.sovereign = system.sovereign;
        this.stateStruct = system.stateStruct;
        this.ecoIdeology = system.ecoIdeology;
        
        this.govType = this.sysDetailed; // Backward compatibility

        // 島国向け外交方針。領土生成後に自動判定される場合がある。
        this.isIsolationist = false;
        this.isolationismManual = false;

        // Grand Empire Logic (Rare Spawn)
        this.isGrandEmpire = false;
        if (Math.random() < 0.01) {
            this.isGrandEmpire = true;
            this.sysBroad = '権威主義';
            this.sysDetailed = '絶対君主制';
            this.sovereign = '君主';
            this.govType = this.sysDetailed;
            
            // Boost stats (Monster Buff)
            this.pop = Math.floor(this.pop * 5.0);
            this.gdp = Math.floor(this.gdp * 10.0);
            this.tech = 3; // Modern
            this.color = `hsl(${Math.random()*360}, 100%, 30%)`; // Darker, more intense color
        }

        this.updateName();
        this.stability = 100;
        this.leader = this.generateLeaderName();
        ensurePoliticalState(this);
        this.governance = clamp(getRegimeProfile(this).gov + (this.tech * 5) + this.legitimacy * 0.08, 0, 100);
        this.unrest = 0;
        
        // Military
        const soldierRatio = this.isGrandEmpire ? 0.5 : 0.1;
        this.soldiers = Math.floor(this.pop * soldierRatio);
        this.soldierQuality = (0.5 + Math.random()) + (this.isGrandEmpire ? 2.0 : 0);
        this.equipQuality = 0.5 + Math.random();
        this.tanks = this.isGrandEmpire ? 100 : 0;
        this.ships = this.isGrandEmpire ? 50 : 0;
        
        // Diplomacy
        this.relations = {}; // { nationId: value (-100 to 100) }
        this.atWarWith = []; // list of nation IDs
        // 相手国ごとの開戦年。講和条件と政変後の外交処理に使う。
        this.warStartedAt = {};
        // 孤立主義国が各国との防衛戦で勝利した回数。
        this.defensiveWins = {};
        // 戦争相手ごとの戦争貢献度。合同講和会議の戦後処理に使う。
        this.warContribution = {};
        this.isolationWarTargets = {};
        // 相手国ごとの停戦期限（年）。講和後5年間は攻撃側の宣戦を禁止する。
        this.truces = {};
        // 領土的に邪魔な格下国へ傀儡化を要求した年（相手国ごと）。
        this.puppetDemandAt = {};
        // 傀儡化を戦争目的として開戦した相手とその年。
        this.warGoalPuppet = {};
        // 大規模国家モードで独立を保つための、初期領土を基準にした規模。
        this.megaCoreTiles = 0;
        // 初期首都周辺の本土。独立国である間は一部を維持する。
        this.megaHomelandTiles = [];
        // 別大陸の内陸飛び地を売却した年。同じ外交イベントでの重複売却を防ぐ。
        this.lastEnclaveSaleYear = -1;
        this.centroid = {x: 0, y: 0};
        this.visualCentroid = {x: 0, y: 0};
        this.visualAngle = 0;
        this.largestComponentSize = 0;
        this.isDead = false;
        this.isRebel = false;
        this.parentName = "";
        this.rebellionCooldown = 0;
        this.isPuppet = false;
        this.masterId = -1;
        this.puppetSince = 0;
        this.allies = []; // List of allied nation IDs (legacy, kept for logic)
        this.allianceId = -1;
        this.organizationIds = [];
        // 外交ドクトリン。体制・軍事力・安定度から初期方針を決め、
        // 各ターンの対象国選定と開戦判断に利用する。
        this.aiDoctrine = this.isGrandEmpire
            ? 'AGGRESSIVE'
            : (this.sysBroad === '民主主義' || this.sysDetailed === '立憲君主制'
                ? 'DIPLOMATIC'
                : (this.sysDetailed?.includes('軍事') || this.sovereign === '軍部'
                    ? 'AGGRESSIVE'
                    : 'BALANCED'));
        this.aiLastActionYear = 0;
        this.aiWarWeariness = 0;
        
        this.cities = [];
        this.history = [];
        this.supportHistory = [];
        this.partySystem = Math.random() < 0.4 ? 'TWO_PARTY' : 'MULTI_PARTY';

        if (this.sysBroad === '民主主義') {
            this.generateParties();
        }

        // 初期領土
        if (x !== undefined && y !== undefined) {
            const tileIdx = y * width + x;
            ownerGrid[tileIdx] = this.id;
            this.tiles = [tileIdx];
            // 初期都市（首都）の生成
            this.cities.push(new City(this.baseName + "府", tileIdx, this.id));
            rememberRegionName(this, tileIdx);
            this.addHistory("建国 (Founded)");
        } else {
            this.tiles = [];
        }

        // 国家の政治・経済・外交特性を反映した、国家固有の政策ツリーを生成。
        this.policyTree = generatePolicyTree(this);
    }

    addHistory(event) {
        pushCappedHistory(this.history, { year: year, event: event });
    }

    generateBaseName() {
        // 立地が分からない命名では固定名を引かない。プールからランダムに
        // 引くと、土地と無関係な国の名前を名乗ってしまうため。
        // 立地が分かる建国は generateLocationBaseName 側で土地判定する。
        for(let i=0; i<100; i++) {
            const name = this.cultureType === 'KANJI'
                ? composeKanjiBaseName()
                : composeKatakanaBaseName();
            if (!isBaseNameTaken(name, this.id)) return name;
        }
        return (this.cultureType === 'KANJI' ? composeKanjiBaseName() : composeKatakanaBaseName())
            + Math.floor(Math.random()*100);
    }

    generateCityName() {
        if (this.cultureType === 'KANJI') {
            const suffix = ["市", "京", "都", "府", "港", "城", "宿", "町", "要塞"];
            for(let i=0; i<100; i++) {
                let name = composeKanjiBaseName() + suffix[Math.floor(Math.random()*suffix.length)];
                if (!isCityNameTaken(name)) return name;
            }
            return composeKanjiBaseName() + "市" + Math.floor(Math.random()*100);
        } else {
            const suffix = ["市", "府", "京", "要塞", "港", "都", "城"];
            for(let i=0; i<100; i++) {
                const base = composeKatakanaBaseName(null, null, true);
                const suf = suffix[Math.floor(Math.random()*suffix.length)];
                let name = base + suf;
                if (!isCityNameTaken(name)) return name;
            }
            return composeKatakanaBaseName(null, null, true) + "市" + Math.floor(Math.random()*100);
        }
    }

    updateName() {
        // 既存国の基本名は、固有名詞固定化を理由に付け替えない。
        // 以前はプール外の名前を持つ国が体制名更新のたびに、土地と
        // 無関係な固定名へランダムに改名されていた。
        const nameInfo = getNationSuffix(this);
        let proposedName = nameInfo.prefix + this.baseName + nameInfo.suffix;

        // Ensure uniqueness
        if (!isNationNameTaken(proposedName, this.id)) {
            this.name = proposedName;
        } else {
            // Check if we should use "Nth Regime" numbering
            const isDemocracy = this.sysBroad === '民主主義';
            
            if (isDemocracy) {
                let baseString = proposedName;
                let startNum = 2;
                
                // Check if already ends in "第N政"
                const match = proposedName.match(/第(\d+)政$/);
                if (match) {
                    baseString = proposedName.substring(0, match.index);
                    startNum = parseInt(match[1]) + 1;
                }

                let finalName = proposedName;
                let counter = startNum;
                
                while (true) {
                    let nextName = baseString + "第" + counter + "政";
                    if (!isNationNameTaken(nextName, this.id)) {
                        finalName = nextName;
                        break;
                    }
                    counter++;
                    if (counter > 1000) {
                        finalName = proposedName + Math.floor(Math.random() * 1000);
                        break;
                    }
                }
                this.name = finalName;
            } else {
                let counter = 2;
                let finalName = proposedName;
                while (true) {
                    let nextName = proposedName + " (" + counter + ")";
                    if (!isNationNameTaken(nextName, this.id)) {
                        finalName = nextName;
                        break;
                    }
                    counter++;
                    if (counter > 100) { 
                        finalName = proposedName + Math.floor(Math.random() * 1000);
                        break;
                    }
                }
                this.name = finalName;
            }
        }

        if (!this.isPuppet) {
            nations.forEach(n => {
                if (n.isPuppet && n.masterId === this.id) {
                    n.updateName();
                }
            });
        }
    }

    generateLeaderName() {
        const first = ["ヨハン", "フリードリヒ", "ルイ", "チャールズ", "アレクサンダー", "ニコライ", "マリア", "エリザベス", "ヴィクトリア", "カトリーヌ", "スレイマン", "カンヒ", "メイジ", "グスタフ", "カメハメハ"];
        const last = ["世", "大王", "公", "卿", "・ボナパルト", "・ロマノフ", "・ハプスブルク", "・ブルボン", "・テューダー", "・ホーエンツォレルン"];
        if (Math.random() < 0.7) {
            return first[Math.floor(Math.random() * first.length)] + (Math.random() < 0.5 ? last[Math.floor(Math.random() * last.length)] : "");
        } else {
            // 日本風
            const jpFirst = ["織田", "豊臣", "徳川", "武田", "上杉", "毛利", "島津", "伊達"];
            const jpLast = ["信長", "秀吉", "家康", "信玄", "謙信", "元就", "義久", "政宗"];
            return jpFirst[Math.floor(Math.random() * jpFirst.length)] + jpLast[Math.floor(Math.random() * jpLast.length)];
        }
    }

    generateParties() {
        this.parties = [];
        this.parliamentSize = 100;
        
        const colors = ['#3498db', '#e74c3c', '#f1c40f', '#2ecc71', '#9b59b6', '#34495e', '#e67e22', '#1abc9c'];
        colors.sort(() => Math.random() - 0.5);
        
        if (this.partySystem === 'TWO_PARTY') {
            // Two major parties
            const supportA = 40 + Math.random() * 15;
            const supportB = 35 + Math.random() * 15;
            const supportC = Math.max(0, 100 - supportA - supportB);
            
            const kanjiNames = ['自由党', '民主党', '共和党', '国民党'];
            const alphaNames = ['Liberals', 'Democrats', 'Republicans', 'Nationals'];
            
            const pool = this.cultureType === 'KANJI' ? [...kanjiNames] : [...alphaNames];
            
            const nameA = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            const nameB = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
            
            this.parties.push({ name: nameA, color: colors[0], support: supportA, seats: Math.round(supportA), ideology: 'Major' });
            this.parties.push({ name: nameB, color: colors[1], support: supportB, seats: Math.round(supportB), ideology: 'Major' });
            
            if (supportC > 0) {
                 this.parties.push({ name: (this.cultureType === 'KANJI' ? '諸派' : 'Others'), color: '#95a5a6', support: supportC, seats: Math.round(supportC), ideology: 'Minor' });
            }
        } else {
            // Multi-Party System
            const numParties = 3 + Math.floor(Math.random() * 3); // 3 to 5
            let remainingSupport = 100;
            
            const kanjiNames = ['自由党', '社会党', '国民党', '民主党', '未来党', '改革党', '平和党', '環境党', '保守党'];
            const alphaNames = ['Liberal Party', 'Socialists', 'National Party', 'Democrats', 'Future Party', 'Reform Party', 'Peace Party', 'Green Party', 'Conservatives'];
            
            const pool = this.cultureType === 'KANJI' ? [...kanjiNames] : [...alphaNames];

            for (let i = 0; i < numParties; i++) {
                if (pool.length === 0) break;
                
                let share;
                if (i === numParties - 1) {
                    share = remainingSupport;
                } else {
                    share = (Math.random() * (remainingSupport / 1.5)) + 5; 
                }
                remainingSupport -= share;
                
                const name = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
                this.parties.push({ 
                    name: name, 
                    color: colors[i % colors.length], 
                    support: share, 
                    seats: Math.round(share),
                    ideology: 'Generic' 
                });
            }
        }
        
        // Normalize seats to 100
        let totalSeats = this.parties.reduce((sum, p) => sum + p.seats, 0);
        if (totalSeats !== 100) {
            // Adjust largest party
            const largest = this.parties.reduce((prev, curr) => prev.seats > curr.seats ? prev : curr);
            largest.seats += (100 - totalSeats);
        }
    }

    getMilitaryPower() {
        // 軍事力計算式: 兵数 * 質 * 装備 * (戦車ボーナス)
        // 戦車倍率は上限付き（旧仕様は無制限で、100年で軍事力6倍になり得た）。
        let tankBonus = 1 + Math.min(1.5, this.tanks * 0.05);
        let base = this.soldiers * this.soldierQuality * this.equipQuality * tankBonus * (1 + this.tech * 0.5);
        if (this.isGrandEmpire) base *= 5.0; // Monster buff
        if (isDefensiveNation(this)) base *= 1.8;
        return base;
    }

    getNavalPower() {
        let power = this.ships * (1 + this.tech * 0.5) * this.equipQuality;
        if (isDefensiveNation(this)) power *= 1.8;
        return power;
    }

    updateCentroid() {
        if (this.tiles.length === 0) {
            this.centroid = {x: 0, y: 0};
            this.visualCentroid = {x: 0, y: 0};
            this.visualAngle = 0;
            this.largestComponentSize = 0;
            return;
        }

        // Standard centroid (average of all tiles)
        // 最大連結成分のBFSと合わせて、Set確保なしのスタンプ方式にする。
        // 走査順と近傍の順序は従来通り。
        const stamp = nextCentroidStamp();
        let sumX = 0, sumY = 0;
        for (let i = 0; i < this.tiles.length; i++) {
            const tileIdx = this.tiles[i];
            sumX += tileIdx % width;
            sumY += Math.floor(tileIdx / width);
            if (tileIdx >= 0 && tileIdx < centroidMemberStamp.length) {
                centroidMemberStamp[tileIdx] = stamp;
            }
        }
        this.centroid.x = sumX / this.tiles.length;
        this.centroid.y = sumY / this.tiles.length;

        let largestComponent = [];
        const stack = [];
        const component = [];
        for (const startIdx of this.tiles) {
            if (startIdx < 0 || startIdx >= centroidVisitedStamp.length) continue;
            if (centroidVisitedStamp[startIdx] === stamp) continue;
            component.length = 0;
            stack.length = 0;
            stack.push(startIdx);
            centroidVisitedStamp[startIdx] = stamp;
            while (stack.length > 0) {
                const currIdx = stack.pop();
                component.push(currIdx);
                const cx = currIdx % width;
                const cy = Math.floor(currIdx / width);
                if (cy + 1 < height) {
                    const nIdx = currIdx + width;
                    if (centroidMemberStamp[nIdx] === stamp
                            && centroidVisitedStamp[nIdx] !== stamp) {
                        centroidVisitedStamp[nIdx] = stamp;
                        stack.push(nIdx);
                    }
                }
                if (cy > 0) {
                    const nIdx = currIdx - width;
                    if (centroidMemberStamp[nIdx] === stamp
                            && centroidVisitedStamp[nIdx] !== stamp) {
                        centroidVisitedStamp[nIdx] = stamp;
                        stack.push(nIdx);
                    }
                }
                if (cx + 1 < width) {
                    const nIdx = currIdx + 1;
                    if (centroidMemberStamp[nIdx] === stamp
                            && centroidVisitedStamp[nIdx] !== stamp) {
                        centroidVisitedStamp[nIdx] = stamp;
                        stack.push(nIdx);
                    }
                }
                if (cx > 0) {
                    const nIdx = currIdx - 1;
                    if (centroidMemberStamp[nIdx] === stamp
                            && centroidVisitedStamp[nIdx] !== stamp) {
                        centroidVisitedStamp[nIdx] = stamp;
                        stack.push(nIdx);
                    }
                }
            }
            if (component.length > largestComponent.length) {
                largestComponent = component.slice();
            }
        }

        this.largestComponentSize = largestComponent.length;

        if (largestComponent.length > 0) {
            // Visual Centroid
            let vSumX = 0, vSumY = 0;
            for (const idx of largestComponent) {
                vSumX += idx % width;
                vSumY += Math.floor(idx / width);
            }
            this.visualCentroid.x = vSumX / largestComponent.length;
            this.visualCentroid.y = vSumY / largestComponent.length;

            // Visual Angle using PCA
            let varX = 0, varY = 0, covXY = 0;
            for (const idx of largestComponent) {
                const x = idx % width;
                const y = Math.floor(idx / width);
                const dx = x - this.visualCentroid.x;
                const dy = y - this.visualCentroid.y;
                varX += dx * dx;
                varY += dy * dy;
                covXY += dx * dy;
            }

            let angle = 0.5 * Math.atan2(2 * covXY, varX - varY);

            // Clamp to +/- 70 degrees (approximately 1.22 radians)
            const maxRad = 70 * Math.PI / 180;
            this.visualAngle = Math.max(-maxRad, Math.min(maxRad, angle));
        } else {
            this.visualCentroid = { ...this.centroid };
            this.visualAngle = 0;
        }
    }

    isCoastal() {
        // 少なくとも1つのタイルが海(0)に接しているか (サンプリング)
        const samples = Math.min(this.tiles.length, 30);
        for(let i=0; i<samples; i++) {
            let tile = this.tiles[Math.floor(Math.random() * this.tiles.length)];
            let cx = tile % width;
            let cy = Math.floor(tile / width);
            let found = false;
            [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
                let nx=cx+dx, ny=cy+dy;
                if(nx>=0 && nx<width && ny>=0 && ny<height) {
                    if(grid[ny*width+nx] === 0) found = true;
                }
            });
            if(found) return true;
        }
        return false;
    }

    isSocialist() {
        return (this.sysDetailed === '前衛党独裁' || (this.ecoIdeology && (this.ecoIdeology.includes('計画') || this.ecoIdeology.includes('統制')) && this.sysBroad === '全体主義'));
    }

    isIslandNation() {
        const cached = islandNationCache.get(this);
        if (cached && cached.year === year
                && cached.terrainRevision === terrainRevision) {
            return cached.value;
        }
        const value = this.computeIslandNation();
        islandNationCache.set(this, { year, terrainRevision, value });
        return value;
    }

    computeIslandNation() {
        if (this.tiles.length < 3) return false;
        const landCount = getLandTileCount();
        if (this.tiles.length > Math.max(80, landCount * 0.22)) return false;
        const tileSet = new Set(this.tiles);
        let waterEdges = 0, foreignEdges = 0, boundaryEdges = 0;
        for (const tile of this.tiles) {
            const x = tile % width, y = Math.floor(tile / width);
            for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
                const nx = x + dx, ny = y + dy;
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
                    waterEdges++; boundaryEdges++; continue;
                }
                const neighbor = ny * width + nx;
                if (grid[neighbor] === 0) waterEdges++;
                else if (!tileSet.has(neighbor)) foreignEdges++;
                if (!tileSet.has(neighbor)) boundaryEdges++;
            }
        }
        return boundaryEdges > 0 && waterEdges / boundaryEdges >= 0.55 && foreignEdges / boundaryEdges <= 0.15;
    }
}

function initializeIslandIsolationism() {
    if (!isIsolationismEnabled) return;
    nations.forEach(n => {
        if (n.isolationismManual || isIsolationistNation(n) || !n.isIslandNation()) return;
        if (Math.random() < 0.45) {
            n.isIsolationist = true;
            n.stability = Math.min(100, n.stability + 10);
            n.addHistory('孤立主義の成立');
            log(`${n.name}で孤立主義が成立しました。`, 'log-info');
        }
    });
}

// 政変・反乱・分裂で生まれる後継国家にも、親国家の外交方針を引き継がせる。
function inheritIsolationism(parent, successor) {
    successor.isIsolationist = parent.isIsolationist === true;
    successor.isolationismManual = parent.isolationismManual === true || successor.isIsolationist;
}

function getLandComponentFromTile(startTile) {
    if (startTile === undefined || startTile < 0 || grid[startTile] === 0) return new Set();
    const component = new Set([startTile]);
    const queue = [startTile];
    for (let i = 0; i < queue.length; i++) {
        const tile = queue[i];
        const x = tile % width, y = Math.floor(tile / width);
        for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const next = ny * width + nx;
            if (grid[next] !== 0 && !component.has(next)) {
                component.add(next);
                queue.push(next);
            }
        }
    }
    return component;
}

function getHomeIslandTiles(home) {
    if (!home) return new Set();
    const start = home.cities.length > 0 ? home.cities[0].tileIdx : home.tiles[0];
    // 結果は開始タイル（首都）と地形だけで決まるため、首都タイルを
    // キーにキャッシュする。地形編集・生成・ロードで無効化される。
    // 戻り値の Set は呼び出し側で変更されない前提で共有する。
    if (homeIslandCacheRevision !== terrainRevision) {
        homeIslandCache.clear();
        homeIslandCacheRevision = terrainRevision;
    }
    if (start !== undefined && homeIslandCache.has(start)) {
        return homeIslandCache.get(start);
    }
    const result = computeHomeIslandTiles(start);
    if (start !== undefined) homeIslandCache.set(start, result);
    return result;
}

function computeHomeIslandTiles(start) {
    const component = getLandComponentFromTile(start);
    if (component.size === 0) return component;

    // 所有権ではなく地形で判定する。外国に占領されても本島判定を失わない。
    const totalLand = getLandTileCount();
    if (component.size > Math.max(300, totalLand * 0.35)) return new Set();

    let boundary = 0;
    let waterBoundary = 0;
    component.forEach(tile => {
        const x = tile % width, y = Math.floor(tile / width);
        for (const [dx, dy] of [[0,1],[0,-1],[1,0],[-1,0]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
                boundary++;
                waterBoundary++;
                continue;
            }
            const next = ny * width + nx;
            if (grid[next] === 0) {
                boundary++;
                waterBoundary++;
            }
        }
    });
    if (boundary === 0 || waterBoundary / boundary < 0.45) return new Set();
    return component;
}

// 島国と孤立主義国は、どちらも本土防衛を優先する国家として扱う。
function isDefensiveNation(nation) {
    if (!nation) return false;
    const islandDefense = isIslandDefenseEnabled && nation.isIslandNation();
    const isolationistDefense = isIsolationismEnabled && nation.isIsolationist === true;
    return islandDefense || isolationistDefense;
}

function hasForeignTerritoryOnHomeIsland(home, foreign) {
    const homeIsland = getHomeIslandTiles(home);
    if (homeIsland.size === 0) return false;
    return foreign.tiles.some(tile => homeIsland.has(tile));
}

function spawnNations() {
    let landTiles = [];
    for(let i=0; i<grid.length; i++) {
        if(grid[i] === 1) landTiles.push(i);
    }

    nationIdCounter = 0;

    if (activeScenario === 'TOTALLER_KRIEG') {
        if (landTiles.length === 0) return;

        // 1. Find Center Tile for Axis
        let centerX = width / 2;
        let centerY = height / 2;
        let axisTile = -1;
        let minDist = Infinity;

        landTiles.forEach(t => {
            let x = t % width;
            let y = Math.floor(t / width);
            let d = (x - centerX)**2 + (y - centerY)**2;
            if (d < minDist) {
                minDist = d;
                axisTile = t;
            }
        });

        // 2. Create Axis
        const axis = new Nation(undefined, axisTile % width, Math.floor(axisTile / width));
        axis.name = "枢軸国";
        axis.color = "#800000"; // Dark Red
        axis.sysBroad = "全体主義";
        axis.sysDetailed = "軍事独裁制";
        axis.sovereign = "独裁者";
        axis.govType = "軍事独裁制";
        axis.tech = 4; // Futuristic
        axis.pop = 50000000;
        axis.gdp = 10000000;
        axis.soldiers = 2000000; // Strong initial army
        axis.tanks = 2000;
        axis.ships = 100;
        axis.stability = 100;
        axis.isGrandEmpire = true;
        
        // Give Axis a head start in territory (Radius 12)
        const axisRadius = 12;
        const axisCenterY = Math.floor(axisTile / width);
        const axisCenterX = axisTile % width;
        
        for(let dy = -axisRadius; dy <= axisRadius; dy++) {
            for(let dx = -axisRadius; dx <= axisRadius; dx++) {
                if(dx*dx + dy*dy <= axisRadius*axisRadius) {
                    let nx = axisCenterX + dx;
                    let ny = axisCenterY + dy;
                    if(nx>=0 && nx<width && ny>=0 && ny<height) {
                        let idx = ny*width + nx;
                        if(grid[idx] !== 0 && ownerGrid[idx] === -1) {
                            ownerGrid[idx] = axis.id;
                            axis.tiles.push(idx);
                        }
                    }
                }
            }
        }
        
        // Generate cities for Axis
        const axisNumCities = Math.max(5, Math.floor(axis.tiles.length / 50));
        for(let k=0; k<axisNumCities; k++) {
             if(axis.tiles.length === 0) break;
             const t = axis.tiles[Math.floor(Math.random() * axis.tiles.length)];
             const tooClose = axis.cities.some(c => getDistSq(c.tileIdx, t) < 100);
             if (!tooClose) {
                 const cityName = axis.generateCityName();
                 axis.cities.push(new City(cityName, t, axis.id));
             }
        }
        
        // Remove used tiles from landTiles
        landTiles = landTiles.filter(t => ownerGrid[t] === -1);
        nations.push(axis);

        // 3. Create Ally
        if (landTiles.length > 0) {
             let rndIdx = Math.floor(Math.random() * landTiles.length);
             let tileIdx = landTiles[rndIdx];
             // Do not remove from landTiles yet, as we will iterate
             
             const ally = new Nation(undefined, tileIdx % width, Math.floor(tileIdx / width));
             ally.name = "連合国";
             ally.sysBroad = "民主主義";
             ally.sysDetailed = "議院内閣制";
             ally.generateParties();
             ally.tech = 3; 
             ally.color = "#00008b"; // Dark Blue
             
             // Massive stats for massive nation
             ally.pop = 100000000;
             ally.gdp = 20000000;
             ally.soldiers = 5000000;
             
             // Assign all remaining land tiles
             landTiles.forEach(t => {
                 if (ownerGrid[t] === -1) {
                     ownerGrid[t] = ally.id;
                     ally.tiles.push(t);
                 }
             });
             
             // Generate cities for the Ally (otherwise it's empty)
             const numCities = Math.max(10, Math.floor(ally.tiles.length / 50));
             for(let k=0; k<numCities; k++) {
                 if(ally.tiles.length === 0) break;
                 const t = ally.tiles[Math.floor(Math.random() * ally.tiles.length)];
                 const tooClose = ally.cities.some(c => getDistSq(c.tileIdx, t) < 100);
                 if (!tooClose) {
                     const cityName = ally.generateCityName();
                     ally.cities.push(new City(cityName, t, ally.id));
                 }
             }
             
             nations.push(ally);
             
             // 5. Diplomacy Setup
             declareWar(ally, axis);
             ally.relations[axis.id] = -100;
             axis.relations[ally.id] = -100;
        }
        
        // Force update centroid for war lines
        nations.forEach(n => n.updateCentroid());

        // Log
        log("徹底抗戦シナリオ開始: 全世界が枢軸帝国に対し宣戦を布告しました。", "log-war");
        
        return;
    } else if (activeScenario === 'GRACEFUL_US') {
        if (landTiles.length === 0) return;
        
        // Create One Massive Nation
        const us = new Nation(undefined, undefined, undefined); // No initial spawn tile yet
        us.name = "アメリカ合衆国";
        us.baseName = "アメリカ";
        us.color = "#3498db"; // Blue
        us.sysBroad = "民主主義";
        us.sysDetailed = "大統領制";
        us.sovereign = "国民";
        us.stateStruct = "連邦国家";
        us.ecoIdeology = "混合経済";
        us.govType = "大統領制";
        us.tech = 3; // Modern
        us.pop = 330000000;
        us.gdp = 23000000;
        us.soldiers = 1000000;
        us.stability = 80;
        
        // Initialize Domestic Politics
        us.parties = [
            { 
                name: "民主党", 
                color: "#3498db", 
                support: 48, 
                seats: 0, 
                ideology: "リベラル",
                stats: { stab: 0.1, tech: 0.05, gdp: 0.01, mil: -0.05 } 
            },
            { 
                name: "共和党", 
                color: "#e74c3c", 
                support: 46, 
                seats: 0, 
                ideology: "保守",
                stats: { stab: 0, tech: 0, gdp: 0.05, mil: 0.1 } 
            },
            { 
                name: "リバタリアン党", 
                color: "#f1c40f", 
                support: 6, 
                seats: 0, 
                ideology: "自由至上主義",
                stats: { stab: -0.2, tech: 0.1, gdp: 0.1, mil: -0.1 } 
            }
        ];
        us.parliamentSize = 535;
        
        // Calculate initial seats
        let remaining = us.parliamentSize;
        us.parties.forEach(p => {
            let s = Math.floor((p.support / 100) * us.parliamentSize);
            p.seats = s;
            remaining -= s;
        });
        // Adjust for remainder (give to largest)
        let largest = us.parties.reduce((prev, curr) => prev.support > curr.support ? prev : curr);
        largest.seats += remaining;

        us.president = { 
            name: "ジョン・ドウ", 
            ideology: "リベラル", 
            term: 1,
            approval: 55,
            party: "民主党"
        };
        us.electionYear = year + 4;
        us.midtermYear = year + 2;
        us.supportHistory = []; // Array of { year, parties: [{name, support}] }
        
        // Assign all land
        landTiles.forEach(tIdx => {
            ownerGrid[tIdx] = us.id;
            us.tiles.push(tIdx);
        });
        
        // Generate State Capitals & Initialize Local Politics
        const numStates = 50;
        for (let i=0; i<numStates; i++) {
            if (us.tiles.length === 0) break;
            const t = us.tiles[Math.floor(Math.random() * us.tiles.length)];
            // Check distance
            const tooClose = us.cities.some(c => getDistSq(c.tileIdx, t) < 100);
            if (!tooClose) {
                const cityName = us.generateCityName();
                const city = new City(cityName, t, us.id);
                
                // Electoral Votes (Census: Base 3 + Random Pop Factor)
                city.electoralVotes = 3 + Math.floor(Math.random() * 10); 

                // Initialize local support with variance
                let total = 0;
                us.parties.forEach(p => {
                    let base = p.support; // National average
                    // Random variance: +/- 20%
                    let variance = (Math.random() - 0.5) * 40;
                    let val = Math.max(0, base + variance);
                    city.partySupport[p.name] = val;
                    total += val;
                });
                // Normalize
                us.parties.forEach(p => {
                    city.partySupport[p.name] = (city.partySupport[p.name] / total) * 100;
                });

                us.cities.push(city);
            }
        }
        
        us.updateCentroid();
        nations.push(us);
        
    } else if (activeScenario === 'MEGA_NATIONS') {
        const numNations = Math.max(2, Math.floor(landTiles.length / 250)); 
        const spawnedSeeds = [];
        
        for(let i=0; i<numNations; i++) {
            if(landTiles.length === 0) break;
            
            // Try to find a land tile that is sufficiently far from other seeds to simulate spaced out major powers
            let bestTileIdx = -1;
            let minDistThreshold = 18; // Try spacing of 18 first, then decrease if needed
            let attempts = 0;
            
            while (attempts < 100) {
                let rndIdx = Math.floor(Math.random() * landTiles.length);
                let tileIdx = landTiles[rndIdx];
                let ty = Math.floor(tileIdx / width);
                let tx = tileIdx % width;
                
                if (ownerGrid[tileIdx] !== -1) {
                    attempts++;
                    continue;
                }
                
                // Check distance to all other spawned seeds
                let tooClose = false;
                for (let seed of spawnedSeeds) {
                    let dist = Math.sqrt((tx - seed.x)**2 + (ty - seed.y)**2);
                    if (dist < minDistThreshold) {
                        tooClose = true;
                        break;
                    }
                }
                
                if (!tooClose) {
                    bestTileIdx = tileIdx;
                    break;
                }
                
                attempts++;
                if (attempts % 20 === 0 && minDistThreshold > 4) {
                    minDistThreshold -= 4; // Relax distance threshold
                }
            }
            
            // Fallback if no tile found with spacing constraints
            if (bestTileIdx === -1) {
                let unowned = landTiles.filter(t => ownerGrid[t] === -1);
                if (unowned.length === 0) break;
                bestTileIdx = unowned[Math.floor(Math.random() * unowned.length)];
            }
            
            // Remove the selected tile from landTiles
            let idxInList = landTiles.indexOf(bestTileIdx);
            if (idxInList !== -1) {
                landTiles.splice(idxInList, 1);
            }
            
            let y = Math.floor(bestTileIdx / width);
            let x = bestTileIdx % width;
            
            spawnedSeeds.push({ x, y });
            
            let n = new Nation(undefined, x, y);
            // Boost stats for MEGA_NATIONS
            n.tech = Math.floor(Math.random() * 2) + 2; // Tech 2 (Industrial) or 3 (Modern)
            n.pop = Math.floor(n.pop * 5.0);
            n.gdp = Math.floor(n.gdp * 8.0);
            n.soldiers = Math.floor(n.pop * 0.15);
            n.soldierQuality += 1.5;
            n.equipQuality += 1.5;
            n.tanks = 80 + Math.floor(Math.random() * 150);
            n.ships = 40 + Math.floor(Math.random() * 80);
            n.stability = 100;
            n.governance = 80;
            n.updateName();
            nations.push(n);
        }
        
        expandTerritoryInitial();

        // 独立国の戦後最低領土を、生成時に与えられた規模から決める。
        nations.forEach(n => {
            n.megaCoreTiles = n.tiles.length;
            n.megaHomelandTiles = createMegaHomelandTiles(n);
        });

        // Generate multiple cities for these massive nations
        nations.forEach(n => {
            if (n.tiles.length === 0) return;
            const numExtraCities = Math.min(6, Math.max(2, Math.floor(n.tiles.length / 100)));
            for (let k = 0; k < numExtraCities; k++) {
                const t = n.tiles[Math.floor(Math.random() * n.tiles.length)];
                const tooClose = n.cities.some(c => getDistSq(c.tileIdx, t) < 64);
                if (!tooClose) {
                    const cityName = n.generateCityName();
                    n.cities.push(new City(cityName, t, n.id));
                }
            }
        });

    } else {
        // Default Spawning Logic
        const numNations = Math.max(2, Math.floor(landTiles.length / 50)); 
        
        for(let i=0; i<numNations; i++) {
            if(landTiles.length === 0) break;
            // ランダムな陸地を選ぶ
            let rndIdx = Math.floor(Math.random() * landTiles.length);
            let tileIdx = landTiles[rndIdx];
            landTiles.splice(rndIdx, 1);
            
            let y = Math.floor(tileIdx / width);
            let x = tileIdx % width;
            
            // 既に誰かの領土ならスキップ（初期配置は離す）
            if(ownerGrid[tileIdx] !== -1) continue;
            
            nations.push(new Nation(undefined, x, y));
        }
        
        // 初期領土拡大 (Flood fill的)
        expandTerritoryInitial();
    }

    // シナリオで改名された国も含め、最終的な国名を地域の記憶へ登録する。
    nations.forEach(n => rememberRegionName(n));
    initializeIslandIsolationism();
}

function expandTerritoryInitial() {
    if (activeScenario === 'MEGA_NATIONS') {
        // Multi-source Dijkstra/BFS partition for clean, smooth Voronoi borders aligned with geographical features
        let dist = new Array(width * height).fill(Infinity);
        let parentNation = new Array(width * height).fill(-1);
        
        let maxDistPossible = 4 * width * height;
        let buckets = Array.from({ length: maxDistPossible }, () => []);
        let currentMinBucket = 0;
        let elementsInBuckets = 0;
        
        function pushToBucket(tileIdx, d, ownerId) {
            if (d < dist[tileIdx]) {
                dist[tileIdx] = d;
                parentNation[tileIdx] = ownerId;
                if (d < buckets.length) {
                    buckets[d].push({ tileIdx, ownerId });
                    elementsInBuckets++;
                }
            }
        }
        
        // Initialize sources
        nations.forEach(n => {
            n.tiles.forEach(tIdx => {
                dist[tIdx] = 0;
                parentNation[tIdx] = n.id;
                buckets[0].push({ tileIdx: tIdx, ownerId: n.id });
                elementsInBuckets++;
            });
        });
        
        while (elementsInBuckets > 0) {
            while (currentMinBucket < buckets.length && buckets[currentMinBucket].length === 0) {
                currentMinBucket++;
            }
            if (currentMinBucket >= buckets.length) break;
            
            let { tileIdx, ownerId } = buckets[currentMinBucket].pop();
            elementsInBuckets--;
            
            if (currentMinBucket > dist[tileIdx]) continue;
            
            let cx = tileIdx % width;
            let cy = Math.floor(tileIdx / width);
            
            let neighbors = [
                [cx+1, cy], [cx-1, cy], [cx, cy+1], [cx, cy-1]
            ];
            
            for (let [nx, ny] of neighbors) {
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                    let nIdx = ny * width + nx;
                    
                    if (grid[nIdx] === 0) continue; // Skip water
                    
                    // Higher movement cost on rough terrain makes borders align with natural barriers (mountains/rivers)
                    let moveCost = 1;
                    if (grid[nIdx] === 2) { // Mountain
                        moveCost = 4;
                    } else if (grid[nIdx] === 4) { // Major River
                        moveCost = 3;
                    } else if (grid[nIdx] === 3) { // River
                        moveCost = 2;
                    }
                    
                    let nextDist = currentMinBucket + moveCost;
                    if (nextDist < dist[nIdx]) {
                        pushToBucket(nIdx, nextDist, ownerId);
                    }
                }
            }
        }
        
        // Rebuild each nation's tiles list based on parentNation assignments
        nations.forEach(n => {
            n.tiles = [];
        });
        
        for (let i = 0; i < width * height; i++) {
            if (parentNation[i] !== -1) {
                ownerGrid[i] = parentNation[i];
                nations[parentNation[i]].tiles.push(i);
            }
        }
        
        nations.forEach(n => n.updateCentroid());
        return;
    }

    // Default 簡易的に各国の周囲を埋める (最適化されたFlood fill)
    let changed = true;
    let loopCount = 0;

    // 未所有の陸地タイルのみを収集
    let landIndices = [];
    for (let i = 0; i < width * height; i++) {
        if (grid[i] !== 0 && ownerGrid[i] === -1) {
            landIndices.push(i);
        }
    }

    // Fisher-Yates シャッフルで処理順序をランダム化 (方向のバイアスを排除)
    for (let i = landIndices.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const temp = landIndices[i];
        landIndices[i] = landIndices[j];
        landIndices[j] = temp;
    }

    // 大規模国家モードではより広い範囲を確実に埋めるためループ上限を200、その他は100に設定
    const maxLoops = (activeScenario === 'MEGA_NATIONS') ? 200 : 100;

    while (changed && loopCount < maxLoops) {
        changed = false;
        let newOwners = [...ownerGrid];
        let nextLandIndices = [];

        for (let i of landIndices) {
            if (ownerGrid[i] !== -1) continue; // 他の処理ですでに所有者が決まった場合はスキップ

            // 隣接タイルをチェック
            let neighbors = [];
            let cx = i % width;
            let cy = Math.floor(i / width);

            [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
                let nx = cx + dx;
                let ny = cy + dy;
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                    let nIdx = ny * width + nx;
                    if (ownerGrid[nIdx] !== -1) {
                        neighbors.push(ownerGrid[nIdx]);
                    }
                }
            });

            if (neighbors.length > 0) {
                // 隣接国の中からランダムに選択（元のロジックを維持）
                let chosen = neighbors[Math.floor(Math.random() * neighbors.length)];
                newOwners[i] = chosen;
                nations[chosen].tiles.push(i);
                changed = true;
            } else {
                // まだ隣接国がない場合は次のループに回す
                nextLandIndices.push(i);
            }
        }
        ownerGrid = newOwners;
        landIndices = nextLandIndices;
        loopCount++;
    }

    // 初期重心計算
    nations.forEach(n => n.updateCentroid());
}


/**
 * メインループとシミュレーション
 */
// バックグラウンド進行のためのWorker設定
const gameWorker = new Worker('game-worker.js');
gameWorker.onmessage = function(e) {
    if (e.data === 'tick') {
        updateGame();
    }
};

let lastLoopErrorLogAt = 0;
function reportLoopError(err) {
    // 例外が毎フレーム起きてもコンソールを埋め尽くさないよう間引く。
    const now = Date.now();
    if (now - lastLoopErrorLogAt >= 5000) {
        lastLoopErrorLogAt = now;
        console.error('ゲームループでエラーが発生しました。', err);
    }
}

// HUD要素は毎フレーム getElementById せず一度だけ引いて使い回す。
let hudElementsCache = null;
function hudElements() {
    if (!hudElementsCache) {
        hudElementsCache = {
            infoYear: document.getElementById('info-year'),
            infoTension: document.getElementById('info-tension'),
            infoPop: document.getElementById('info-pop'),
            topYear: document.getElementById('top-ui-year'),
            topTension: document.getElementById('top-ui-tension'),
            infoHegemon: document.getElementById('info-hegemon'),
            infoConcert: document.getElementById('info-concert'),
            rankingModal: document.getElementById('ranking-modal')
        };
    }
    return hudElementsCache;
}

function updateGame() {
    try {
    if (!isDrawing && !isPaused) {
        frameCounter++;
        // 速度スライダー(1-20)は指数スケール: 最小で1年/秒、10で従来の
        // デフォルト(約10年/秒)、最大で約320年/秒まで広がる
        let yearsPerSecond = simSpeed <= 10
            ? Math.pow(10, (simSpeed - 1) / 9)
            : 10 * Math.pow(2, (simSpeed - 10) / 2);
        let yearsPerFrame = yearsPerSecond / 60;
        if (activeScenario === 'QUIET_SPARKS') yearsPerFrame /= 5;
        speedAccumulator += yearsPerFrame;
        let advancedYears = 0;
        while (speedAccumulator >= 1) {
            speedAccumulator -= 1;
            simulateTick();
            year++;
            advancedYears++;
        }
        if (advancedYears > 0) {
            const els = hudElements();
            els.infoYear.innerText = year;
            els.infoTension.innerText = worldTension.toFixed(1) + "%";
            els.infoTension.style.color = `rgb(${worldTension*2.55}, ${255 - worldTension*2.55}, 0)`;
            const popText = String(formatNum(lastTotalPop));
            if (els.infoPop.innerText !== popText) els.infoPop.innerText = popText;

            // Top Bar Updates
            els.topYear.innerText = year;
            const tVal = worldTension.toFixed(1);
            const tEl = els.topTension;
            tEl.innerText = tVal + "%";
            tEl.style.color = worldTension > 50 ? "#ff6b6b" : "#4db8ff";

            // Hegemon Update
            const hEl = els.infoHegemon;
            if (hegemonId !== -1) {
                const h = nations.find(n => n.id === hegemonId);
                if (h) {
                    hEl.innerText = h.name + " (" + hegemonStatus + ")";
                    hEl.style.color = safeColor(h.color, '#ccc');
                } else {
                    hEl.innerText = "なし";
                    hEl.style.color = "#ccc";
                }
            } else {
                hEl.innerText = "なし";
                hEl.style.color = "#ccc";
            }

            // Concert of Powers Update
            const cEl = els.infoConcert;
            if (cEl) {
                if (concertDuration > 0) {
                    cEl.innerText = `発足中 (残り ${concertDuration}年)`;
                    cEl.style.color = "#00ffff";
                } else {
                    cEl.innerText = "非発足";
                    cEl.style.color = "#ccc";
                }
            }

            // Real-time Ranking Update
            if (els.rankingModal.style.display === 'block') {
                renderRankingContent();
            }
        }
    }
    } catch (err) {
        // 破損セーブ等で例外が起きても画面全体を止めない。
        // 中途半端なティックを繰り返して状態をさらに壊さないよう一時停止し、
        // ユーザーが再開・ロードし直せる状態を保つ。
        isPaused = true;
        reportLoopError(err);
    }
}

let lastPausedRenderSignature = null;
let lastPanelSignature = null;
function nationsByIdForPanel(id) {
    return nations.find(n => n.id === id) || null;
}

function loop() {
    try {
        // 軽量モードは描画を30FPS相当に抑え、シミュレーションの進行は止めない。
        if (renderMode === 'lightweight' && (++lightweightFrameCounter % 2 !== 0)) {
            return;
        }

        // 状態が変わらないフレームは全タイル描画を繰り返さない。
        // 実行中でも、年が進むのは最大で毎フレームではなく速度次第なので、
        // 変化のないフレーム（低速時が大半）を丸ごと省く。ズーム/パン/
        // 地図モード/選択/地形編集(renderRevision)/年/国家・同盟の表示状態
        // のどれかが変われば再描画する。戦術表示のアニメーション
        // （増援ラインの破線）が動く条件のときだけ毎フレーム描く。
        const selected = selectedNationId !== -1
            ? nations.find(n => n.id === selectedNationId) : null;
        const animatedTactical = !isPaused && !isDrawing
            && renderMode !== 'lightweight' && zoomLevel > 1.2
            && selected && !selected.isDead && selected.atWarWith.length > 0;
        if (!animatedTactical && !isDrawing) {
            // 年次処理の外で起きる変化（神の介入・改称・色変更等）も
            // 拾えるよう、国家・同盟の表示に関わる状態を署名に含める。
            let stateHash = '';
            for (const n of nations) {
                stateHash += n.id + ':' + n.color + ':' + n.name + ':'
                    + n.allianceId + ':' + (n.isPuppet ? n.masterId : -1) + ':'
                    + (n.isDead ? 1 : 0) + ':' + n.cities.length + ':'
                    + n.atWarWith.join(',') + ':' + n.allies.join(',') + ';';
            }
            for (const a of alliances) {
                stateHash += a.id + ':' + a.color + ':' + a.name + ':'
                    + a.members.length + ';';
            }
            const signature = [
                renderRevision, width, height, canvas.width, canvas.height,
                canvas.clientWidth, canvas.clientHeight,
                window.devicePixelRatio || 1, mapMode, renderMode, activeScenario,
                zoomLevel, panX, panY, mapRotationDeg, isLabelCameraFollowEnabled,
                isTerrainEditMode, isPaused,
                selectedNationId,
                selected ? [selected.stability, selected.gdp, selected.pop,
                    selected.soldiers, selected.tanks, selected.ships,
                    selected.tech, selected.leader, selected.sysDetailed,
                    selected.regimeSupport, selected.legitimacy].join(':') : '',
                year, stateHash
            ].join('|');
            if (signature === lastPausedRenderSignature) return;
            lastPausedRenderSignature = signature;
        } else {
            lastPausedRenderSignature = null;
        }

        const dpr = window.devicePixelRatio || 1;
        ctx.fillStyle = "#222";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.save();
        ctx.scale(dpr, dpr);

        renderMap();

        // Logic is now handled by updateGame via Worker

        if (selectedNationId !== -1) {
            // パネルの値は年次処理でしか変わらないので、毎フレームの
            // DOM書き換えを避け、年・選択・編集(renderRevision)が
            // 変わった時だけ更新する。
            const sel = nationsByIdForPanel(selectedNationId);
            const panelSignature = [
                year, selectedNationId, renderRevision,
                sel ? sel.name : '', sel ? sel.color : '',
                sel ? sel.atWarWith.join(',') : '',
                sel ? sel.allianceId : '', alliances.length
            ].join('|');
            if (panelSignature !== lastPanelSignature) {
                lastPanelSignature = panelSignature;
                updateNationPanel();
            }
        } else {
            lastPanelSignature = null;
        }

        ctx.restore();
    } catch (err) {
        // 描画/パネル更新で例外が起きても rAF を止めない (finally で再予約)。
        // 次フレームで再試行できるよう署名を破棄し、save 済みの変換を戻す。
        lastPausedRenderSignature = null;
        reportLoopError(err);
        try {
            // renderMap 内の save が残っている場合も含めて巻き戻す。
            // スタックが空の状態での restore は無害。
            for (let i = 0; i < 4; i++) ctx.restore();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
        } catch (restoreErr) {
            // canvas が使えない状態ではこれ以上できることがない。
        }
    } finally {
        animationFrame = requestAnimationFrame(loop);
    }
}

function getOperationName(attacker, defender) {
    const operationPrefixesJP = ["「旭日」", "「蒼天」", "「鳳凰」", "「鉄槌」", "「暁」", "「神風」", "「雷撃」", "「疾風」", "「怒濤」", "「金剛」"];
    const operationSuffixesJP = ["制圧作戦", "侵攻作戦", "突破計画", "掃討作戦", "電撃作戦", "奪還計画"];
    
    const operationPrefixesEN = ["Op. ", "Plan ", "Project ", "Task Force "];
    const operationSuffixesEN = ["Overlord", "Barbarossa", "Downfall", "Eclipse", "Vanguard", "Ironclad", "Chariot", "Cobra", "Avalanche"];
    
    // Stable hash based on IDs to prevent flickering
    const seed = (attacker.id * 17 + defender.id * 31) % 100;
    
    if (attacker.cultureType === 'KANJI') {
        const p = operationPrefixesJP[seed % operationPrefixesJP.length];
        const s = operationSuffixesJP[(seed >> 1) % operationSuffixesJP.length];
        return p + s;
    } else {
        const p = operationPrefixesEN[seed % operationPrefixesEN.length];
        const s = operationSuffixesEN[(seed >> 1) % operationSuffixesEN.length];
        return p + s;
    }
}

let activeTacticalLabels = [];

function clearActiveTacticalLabels() {
    activeTacticalLabels = [];
}

function getNonOverlappingY(x, y, width, height) {
    let currentY = y;
    let foundOverlap = true;
    let attempts = 0;
    const maxAttempts = 20;
    const shiftStep = 15; // Shift up/down to find a free space

    while (foundOverlap && attempts < maxAttempts) {
        foundOverlap = false;
        const box = {
            left: x - width / 2 - 8,
            right: x + width / 2 + 8,
            top: currentY - height / 2 - 4,
            bottom: currentY + height / 2 + 4
        };

        for (const existing of activeTacticalLabels) {
            // Check for collision
            const isOverlap = !(
                box.right < existing.left ||
                box.left > existing.right ||
                box.bottom < existing.top ||
                box.top > existing.bottom
            );

            if (isOverlap) {
                foundOverlap = true;
                // Alternate shifting up and down
                const sign = (attempts % 2 === 0) ? -1 : 1;
                const multiplier = Math.floor(attempts / 2) + 1;
                currentY = y + sign * multiplier * shiftStep;
                break;
            }
        }
        attempts++;
    }

    // Record the final non-overlapping box
    activeTacticalLabels.push({
        left: x - width / 2 - 8,
        right: x + width / 2 + 8,
        top: currentY - height / 2 - 4,
        bottom: currentY + height / 2 + 4
    });

    return currentY;
}

function drawArrowheadOnLine(ctx, x1, y1, x2, y2, color) {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const dist = Math.sqrt((x2 - x1)**2 + (y2 - y1)**2);
    if (dist < 15) return;
    
    // Flowing arrows along the line
    const flowOffset = (Date.now() / 40) % 40;
    
    ctx.save();
    ctx.fillStyle = color;
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    
    // Draw running arrowheads
    for (let d = flowOffset; d < dist - 15; d += 40) {
        const ratio = d / dist;
        const px = x1 + (x2 - x1) * ratio;
        const py = y1 + (y2 - y1) * ratio;
        
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - 5 * Math.cos(angle - Math.PI / 6), py - 5 * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(px - 5 * Math.cos(angle + Math.PI / 6), py - 5 * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
    }
    
    // Tip arrowhead at the absolute end
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 9 * Math.cos(angle - Math.PI / 6), y2 - 9 * Math.sin(angle - Math.PI / 6));
    ctx.lineTo(x2 - 9 * Math.cos(angle + Math.PI / 6), y2 - 9 * Math.sin(angle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();
}

function drawArrowheadAlongCurve(ctx, x1, y1, cx, cy, x2, y2, color) {
    const getBezierPoint = (t) => {
        const u = 1 - t;
        return {
            x: u * u * x1 + 2 * u * t * cx + t * t * x2,
            y: u * u * y1 + 2 * u * t * cy + t * t * y2
        };
    };
    
    const getBezierTangent = (t) => {
        const u = 1 - t;
        const tx = 2 * u * (cx - x1) + 2 * t * (x2 - cx);
        const ty = 2 * u * (cy - y1) + 2 * t * (y2 - cy);
        return Math.atan2(ty, tx);
    };

    ctx.save();
    ctx.fillStyle = color;
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    
    const numArrowheads = 3;
    const flowOffset = (Date.now() / 1500) % (1 / numArrowheads);
    
    for (let i = 0; i < numArrowheads; i++) {
        const t = (flowOffset + i / numArrowheads) % 1.0;
        if (t < 0.1 || t > 0.9) continue;
        
        const pos = getBezierPoint(t);
        const angle = getBezierTangent(t);
        
        ctx.beginPath();
        ctx.moveTo(pos.x, pos.y);
        ctx.lineTo(pos.x - 5 * Math.cos(angle - Math.PI / 6), pos.y - 5 * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(pos.x - 5 * Math.cos(angle + Math.PI / 6), pos.y - 5 * Math.sin(angle + Math.PI / 6));
        ctx.closePath();
        ctx.fill();
    }
    
    // Tip arrowhead
    const endAngle = getBezierTangent(0.98);
    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - 9 * Math.cos(endAngle - Math.PI / 6), y2 - 9 * Math.sin(endAngle - Math.PI / 6));
    ctx.lineTo(x2 - 9 * Math.cos(endAngle + Math.PI / 6), y2 - 9 * Math.sin(endAngle + Math.PI / 6));
    ctx.closePath();
    ctx.fill();
    
    ctx.restore();
}

function drawTacticalLabel(ctx, x, y, label, color) {
    ctx.save();
    ctx.font = 'bold 9px "Segoe UI", "Yu Gothic", "SimHei", sans-serif';
    const textWidth = ctx.measureText(label).width;
    const labelHeight = 13;
    
    // Resolve overlap (using textWidth + 12 to leave room for the LED indicator dot)
    const deconflictedY = getNonOverlappingY(x, y, textWidth + 12, labelHeight);
    
    const padX = 6;
    const padY = 3;
    const rectX = x - textWidth / 2 - padX - 4;
    const rectY = deconflictedY - labelHeight / 2 - padY;
    const rectW = textWidth + padX * 2 + 8;
    const rectH = labelHeight + padY * 2;

    // 文字のカメラ追従がオフなら、地図が回ってもラベルは
    // 画面に対して水平に保つ。オンなら地図と一緒に回る。
    ctx.translate(x, deconflictedY);
    ctx.rotate(labelInnerRotationRad(0, mapRotationTransform().rad));
    ctx.translate(-x, -deconflictedY);
    
    // 1. Shadow glow
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    
    // 2. Main Background Panel (Semi-transparent dark glassmorphism)
    ctx.fillStyle = "rgba(10, 12, 16, 0.92)";
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(rectX, rectY, rectW, rectH, 3);
    } else {
        ctx.rect(rectX, rectY, rectW, rectH);
    }
    ctx.fill();
    
    // 3. Glowing Border
    ctx.shadowBlur = 0; // Disable shadow for clean borders
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(rectX, rectY, rectW, rectH, 3);
    } else {
        ctx.rect(rectX, rectY, rectW, rectH);
    }
    ctx.stroke();
    
    // 4. Cyber HUD corner brackets (Outer visual enhancement)
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    const len = 3;
    // Top-Left
    ctx.beginPath();
    ctx.moveTo(rectX - 1, rectY + len);
    ctx.lineTo(rectX - 1, rectY - 1);
    ctx.lineTo(rectX + len, rectY - 1);
    ctx.stroke();
    // Bottom-Right
    ctx.beginPath();
    ctx.moveTo(rectX + rectW + 1, rectY + rectH - len);
    ctx.lineTo(rectX + rectW + 1, rectY + rectH + 1);
    ctx.lineTo(rectX + rectW - len, rectY + rectH + 1);
    ctx.stroke();
    
    // 5. LED Status Dot
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(rectX + padX + 2, deconflictedY, 2.5, 0, Math.PI * 2);
    ctx.fill();
    
    // 6. Text Label
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, rectX + padX + 9, deconflictedY);
    
    ctx.restore();
}

// 戦線の数値は小さなパネルに入れず、攻撃側・防御側それぞれの領土側に
// 数字だけを置く。国境の上に文字が重ならないよう、黒い縁取りだけを使う。
function drawFrontlineForceNumber(ctx, x, y, force, color) {
    const label = formatNum(force);
    ctx.save();
    ctx.font = 'bold 10px "Segoe UI", "Yu Gothic", "SimHei", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.9)";
    // 文字のカメラ追従がオフなら、地図が回っても数字は
    // 画面に対して水平に保つ。オンなら地図と一緒に回る。
    ctx.translate(x, y);
    ctx.rotate(labelInnerRotationRad(0, mapRotationTransform().rad));
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = color || "#ffffff";
    ctx.fillText(label, 0, 0);
    ctx.restore();
}

function getBorderPairs(attacker, defender) {
    const borderPairs = [];
    const defenderTiles = new Set(defender.tiles);

    attacker.tiles.forEach(tileIdx => {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width);
        [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(([dx, dy]) => {
            const nx = x + dx;
            const ny = y + dy;
            const neighborIdx = ny * width + nx;
            if (nx >= 0 && nx < width && ny >= 0 && ny < height && defenderTiles.has(neighborIdx)) {
                borderPairs.push({ attacker: tileIdx, defender: neighborIdx });
            }
        });
    });

    return borderPairs;
}

// 同じ2国の国境でも、第三国や海で分断された区間は別の戦線として扱う。
// 国境タイルのペアを4近傍で連結し、接触している区間ごとにまとめる。
function getFrontlineSegments(attacker, defender) {
    const borderPairs = getBorderPairs(attacker, defender);
    if (borderPairs.length === 0) return [];

    const segments = [];
    const visited = new Set();
    const isAdjacent = (a, b) => {
        const ax = a % width;
        const ay = Math.floor(a / width);
        const bx = b % width;
        const by = Math.floor(b / width);
        return Math.abs(ax - bx) + Math.abs(ay - by) <= 1;
    };

    borderPairs.forEach((_, startIndex) => {
        if (visited.has(startIndex)) return;
        const queue = [startIndex];
        const component = [];
        visited.add(startIndex);

        while (queue.length > 0) {
            const currentIndex = queue.shift();
            const current = borderPairs[currentIndex];
            component.push(current);
            borderPairs.forEach((candidate, candidateIndex) => {
                if (visited.has(candidateIndex)) return;
                if (isAdjacent(current.attacker, candidate.attacker)
                    || isAdjacent(current.defender, candidate.defender)) {
                    visited.add(candidateIndex);
                    queue.push(candidateIndex);
                }
            });
        }
        segments.push(component);
    });

    return segments;
}

function drawLandFrontlineForceNumbers(ctx, attacker, defender, offsetX, offsetY) {
    const segments = getFrontlineSegments(attacker, defender);
    segments.forEach(segment => {
        const attackerTiles = [...new Set(segment.map(pair => pair.attacker))];
        const defenderTiles = [...new Set(segment.map(pair => pair.defender))];
        const borderX = offsetX + segment.reduce((sum, pair) =>
            sum + (pair.attacker % width + pair.defender % width + 1) * TILE_SIZE / 2, 0) / segment.length;
        const borderY = offsetY + segment.reduce((sum, pair) =>
            sum + (Math.floor(pair.attacker / width) + Math.floor(pair.defender / width) + 1) * TILE_SIZE / 2, 0) / segment.length;

        const attackerCenter = attackerTiles.reduce((sum, tile) => ({
            x: sum.x + tile % width,
            y: sum.y + Math.floor(tile / width)
        }), { x: 0, y: 0 });
        const defenderCenter = defenderTiles.reduce((sum, tile) => ({
            x: sum.x + tile % width,
            y: sum.y + Math.floor(tile / width)
        }), { x: 0, y: 0 });
        const dx = defenderCenter.x / defenderTiles.length - attackerCenter.x / attackerTiles.length;
        const dy = defenderCenter.y / defenderTiles.length - attackerCenter.y / attackerTiles.length;
        const length = Math.hypot(dx, dy) || 1;
        const separation = TILE_SIZE * 0.7;
        const normalX = dx / length * separation;
        const normalY = dy / length * separation;

        drawFrontlineForceNumber(ctx, borderX - normalX, borderY - normalY,
            getFrontlineDeployedSoldiers(attacker, defender.id, false, attackerTiles), attacker.color);
        drawFrontlineForceNumber(ctx, borderX + normalX, borderY + normalY,
            getFrontlineDeployedSoldiers(defender, attacker.id, false, defenderTiles), defender.color);
    });
}

function drawTacticalArrow(ctx, x1, y1, x2, y2, color, label, isAmphibious) {
    ctx.save();
    
    const isRed = color.includes("255, 59, 48");
    const baseColor = isRed ? "rgba(255, 59, 48, 0.18)" : "rgba(0, 240, 255, 0.18)";
    const foregroundColor = color;
    
    let midX, midY;
    if (isAmphibious) {
        midX = (x1 + x2) / 2;
        midY = (y1 + y2) / 2 - Math.abs(x1 - x2) * 0.15 - 10;
    }

    // LAYER 1: Thick translucent solid base path (representing the operations corridor)
    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 4.5;
    ctx.setLineDash([]);
    ctx.beginPath();
    if (isAmphibious) {
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(midX, midY, x2, y2);
    } else {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
    }
    ctx.stroke();

    // LAYER 2: Thin bright animated foreground line with marching pattern and glowing drop shadow
    ctx.strokeStyle = foregroundColor;
    ctx.lineWidth = 1.2;
    ctx.shadowColor = foregroundColor;
    ctx.shadowBlur = 4;
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -Math.floor(Date.now() / 60) % 10;
    
    ctx.beginPath();
    if (isAmphibious) {
        ctx.moveTo(x1, y1);
        ctx.quadraticCurveTo(midX, midY, x2, y2);
    } else {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    
    ctx.restore();

    // LAYER 3: Flowing arrows along the curve / line
    if (isAmphibious) {
        drawArrowheadAlongCurve(ctx, x1, y1, midX, midY, x2, y2, foregroundColor);
    } else {
        drawArrowheadOnLine(ctx, x1, y1, x2, y2, foregroundColor);
    }
}

function drawReinforcementLine(ctx, x1, y1, x2, y2, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.lineDashOffset = -Math.floor(Date.now() / 100) % 6;
    
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
}

// 前線に配備されている兵力を、国全体の兵力から概算する。
// 軍事密度グリッドがある場合はその分布を優先し、初期化直後など密度が
// まだない場合は前線タイルの割合を使う。
function getFrontlineDeployedSoldiers(nation, enemyId, isNaval = false, frontlineTileIndices = null) {
    if (!nation || nation.soldiers <= 0) return 0;

    const frontlineTiles = (frontlineTileIndices || nation.tiles).filter(tileIdx => {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width);
        return [[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => {
            const nx = x + dx;
            const ny = y + dy;
            return nx >= 0 && nx < width && ny >= 0 && ny < height
                && ownerGrid[ny * width + nx] === enemyId;
        });
    });

    // 海上作戦には隣接する前線タイルがないため、上陸作戦に割り当てる
    // 戦力を全軍の一定割合として扱う。
    if (frontlineTiles.length === 0) {
        return Math.floor(nation.soldiers * (isNaval ? 0.2 : 0.1));
    }

    const frontlineWeight = frontlineTiles.reduce((sum, tileIdx) => sum + (militaryGrid[tileIdx] || 0), 0);
    const totalWeight = nation.tiles.reduce((sum, tileIdx) => sum + (militaryGrid[tileIdx] || 0), 0);
    const distributionRatio = totalWeight > 0
        ? frontlineWeight / totalWeight
        : frontlineTiles.length / Math.max(1, nation.tiles.length);
    const deploymentRatio = clamp(distributionRatio * 1.25, 0.1, 0.9);
    return Math.floor(nation.soldiers * deploymentRatio);
}

function drawFrontlineForceLabel(ctx, x, y, attacker, defender, isNaval) {
    const attackerForces = getFrontlineDeployedSoldiers(attacker, defender.id, isNaval);
    const defenderForces = getFrontlineDeployedSoldiers(defender, attacker.id, false);
    const dx = defender.visualCentroid.x - attacker.visualCentroid.x;
    const dy = defender.visualCentroid.y - attacker.visualCentroid.y;
    const length = Math.hypot(dx, dy) || 1;
    const separation = TILE_SIZE * 1.3;
    const normalX = dx / length * separation;
    const normalY = dy / length * separation;
    drawFrontlineForceNumber(ctx, x - normalX, y - normalY, attackerForces, attacker.color);
    drawFrontlineForceNumber(ctx, x + normalX, y + normalY, defenderForces, defender.color);
}

function renderTacticalPlans(ctx, offsetX, offsetY) {
    if (zoomLevel <= 1.2 || isDrawing) return;

    // Clear active labels tracking list for the new frame
    clearActiveTacticalLabels();

    // If no nation is selected, do not render any tactical plans to keep map extremely clear
    if (selectedNationId === -1) return;

    // 1. Render Reinforcement flow lines for the selected nation only
    const selectedNation = nations.find(n => n.id === selectedNationId);
    if (selectedNation && !selectedNation.isDead && selectedNation.atWarWith.length > 0 && selectedNation.cities.length > 1) {
        const capital = selectedNation.cities[0];
        const cx = offsetX + (capital.tileIdx % width) * TILE_SIZE + TILE_SIZE / 2;
        const cy = offsetY + Math.floor(capital.tileIdx / width) * TILE_SIZE + TILE_SIZE / 2;
        
        selectedNation.cities.slice(1).forEach(city => {
            const rx = offsetX + (city.tileIdx % width) * TILE_SIZE + TILE_SIZE / 2;
            const ry = offsetY + Math.floor(city.tileIdx / width) * TILE_SIZE + TILE_SIZE / 2;
            drawReinforcementLine(ctx, rx, ry, cx, cy, "rgba(255, 183, 0, 0.45)"); // Semi-transparent amber
        });
    }

    // 2. Render combat arrows between nations at war (only if attacker or defender is the selected nation)
    const renderedArrows = new Set();

    nations.forEach(attacker => {
        if (attacker.isDead || attacker.atWarWith.length === 0) return;
        
        attacker.atWarWith.forEach(defId => {
            const defender = nations.find(d => d.id === defId);
            if (!defender || defender.isDead) return;
            
            // Only render if either attacker or defender is the selected nation
            if (attacker.id !== selectedNationId && defender.id !== selectedNationId) return;

            // Attacker visual centroid
            const ax = offsetX + attacker.visualCentroid.x * TILE_SIZE;
            const ay = offsetY + attacker.visualCentroid.y * TILE_SIZE;
            
            // Check neighbor status
            const neighbor = isNeighbor(attacker, defender);
            const canNavalInvade = (attacker.tech >= 3 && attacker.ships >= 20 && attacker.isCoastal() && defender.isCoastal());
            // 陸上戦線は接続している国境区間ごとに描画する。海上戦線は攻撃方向ごとに判定する。
            const key = neighbor
                ? [attacker.id, defId].sort((a, b) => a - b).join('-')
                : `${attacker.id}-${defId}`;
            if (renderedArrows.has(key)) return;
            renderedArrows.add(key);
            
            if (neighbor) {
                // 国境の両側に、各国の攻撃用兵力を数字だけで表示する。
                drawLandFrontlineForceNumbers(ctx, attacker, defender, offsetX, offsetY);
            } else if (canNavalInvade) {
                // 上陸戦線の表示位置を、攻撃側と防御側の最寄りの沿岸都市から決める。
                let startCity = attacker.cities[0];
                let endCity = defender.cities[0];
                
                // Find closest cities
                let minDist = Infinity;
                attacker.cities.forEach(ac => {
                    defender.cities.forEach(dc => {
                        const ax_g = ac.tileIdx % width;
                        const ay_g = Math.floor(ac.tileIdx / width);
                        const dx_g = dc.tileIdx % width;
                        const dy_g = Math.floor(dc.tileIdx / width);
                        const dist = (ax_g - dx_g)**2 + (ay_g - dy_g)**2;
                        if (dist < minDist) {
                            minDist = dist;
                            startCity = ac;
                            endCity = dc;
                        }
                    });
                });
                
                let sx = ax, sy = ay;
                if (startCity) {
                    sx = offsetX + (startCity.tileIdx % width) * TILE_SIZE + TILE_SIZE / 2;
                    sy = offsetY + Math.floor(startCity.tileIdx / width) * TILE_SIZE + TILE_SIZE / 2;
                }
                
                let tx = offsetX + defender.visualCentroid.x * TILE_SIZE, ty = offsetY + defender.visualCentroid.y * TILE_SIZE;
                if (endCity) {
                    tx = offsetX + (endCity.tileIdx % width) * TILE_SIZE + TILE_SIZE / 2;
                    ty = offsetY + Math.floor(endCity.tileIdx / width) * TILE_SIZE + TILE_SIZE / 2;
                }
                
                // 上陸作戦も矢印ではなく、海上戦線の配備兵力を表示する。
                const midX = (sx + tx) / 2;
                const midY = (sy + ty) / 2 - Math.abs(sx - tx) * 0.075 - 5;
                drawFrontlineForceLabel(ctx, midX, midY, attacker, defender, true);
            }
        });
    });
}

function renderMap() {
    const isLightweight = renderMode === 'lightweight';
    const logicalWidth = canvas.clientWidth;
    const logicalHeight = canvas.clientHeight;
    // 回転後の外接矩形が画面全体に収まるようにスケール調整
    // （0.95倍のマージンを持たせる）。回転0では従来と同一。
    const rot = mapRotationTransform();
    const bboxWidth = Math.abs(rot.cos) * width * TILE_SIZE + Math.abs(rot.sin) * height * TILE_SIZE;
    const bboxHeight = Math.abs(rot.sin) * width * TILE_SIZE + Math.abs(rot.cos) * height * TILE_SIZE;
    mapScale = Math.min(logicalWidth / bboxWidth, logicalHeight / bboxHeight) * 0.95;

    ctx.save();
    ctx.translate(logicalWidth / 2 + panX, logicalHeight / 2 + panY);
    ctx.scale(mapScale * zoomLevel, mapScale * zoomLevel);
    // 中心基準で平面回転する（getGridPos の逆変換と対。
    // ワールド座標系の描画はそのまま使える）
    ctx.rotate(rot.rad);
    ctx.translate(-(width * TILE_SIZE) / 2, -(height * TILE_SIZE) / 2);

    const offsetX = 0;
    const offsetY = 0;

    // タイルごとの nations.find（タイル数×国家数）を避けるため、
    // フレーム冒頭でIDマップと所有者→塗り色のキャッシュを作る。
    // 塗りは同じ色が横に続く範囲を1回の fillRect にまとめる。
    const nationsByIdRender = {};
    nations.forEach(n => { nationsByIdRender[n.id] = n; });
    const alliancesByIdRender = {};
    alliances.forEach(a => { alliancesByIdRender[a.id] = a; });
    const ownerColorCache = {};
    const ownerFillColor = (owner) => {
        if (owner in ownerColorCache) return ownerColorCache[owner];
        const nat = nationsByIdRender[owner];
        let fillColor = null;
        if (nat) {
            fillColor = nat.color;
            if (mapMode === 'alliance') {
                if (nat.allianceId !== -1) {
                    const alliance = alliancesByIdRender[nat.allianceId];
                    if (alliance) fillColor = alliance.color;
                } else if (nat.isPuppet && nat.masterId !== -1) {
                    const master = nationsByIdRender[nat.masterId];
                    if (master) {
                        if (master.allianceId !== -1) {
                            const alliance = alliancesByIdRender[master.allianceId];
                            if (alliance) fillColor = alliance.color;
                        } else {
                            fillColor = master.color;
                        }
                    }
                }
            } else if (nat.isPuppet && nat.masterId !== -1) {
                const master = nationsByIdRender[nat.masterId];
                if (master) fillColor = master.color;
            }
        }
        ownerColorCache[owner] = fillColor;
        return fillColor;
    };
    let runColor = null, runStartX = 0, runEndX = -1, runY = -1;
    const flushRun = () => {
        if (runColor === null) return;
        ctx.fillStyle = runColor;
        ctx.fillRect(offsetX + runStartX * TILE_SIZE, offsetY + runY * TILE_SIZE,
            (runEndX - runStartX + 1) * TILE_SIZE, TILE_SIZE);
        runColor = null;
    };
    const queueTile = (color, x, y) => {
        if (color === runColor && y === runY && x === runEndX + 1) {
            runEndX = x;
            return;
        }
        flushRun();
        runColor = color; runStartX = x; runEndX = x; runY = y;
    };

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = y * width + x;
            const type = grid[i];
            const owner = ownerGrid[i];
            
            let color = COLORS.WATER;
            if (type === 1) {
                // Elevation gradient for land
                if (mapMode === 'terrain') {
                    const h = elevationGrid[i];
                    // 0.0 (Green) -> 0.5 (Dark Green) -> 0.8 (Brown) -> 1.0 (White)
                    if (h < 0.3) {
                        const v = Math.floor(h * 3.3 * 50);
                        color = `rgb(${50-v}, ${100+v}, ${50-v})`;
                    } else if (h < 0.6) {
                        const v = Math.floor((h-0.3) * 3.3 * 50);
                        color = `rgb(${100+v}, ${150-v}, 50)`;
                    } else if (h < 0.8) {
                        const v = Math.floor((h-0.6) * 5 * 100);
                        color = `rgb(${160+v}, ${140+v}, 100)`;
                    } else {
                        const v = Math.floor((h-0.8) * 5 * 155);
                        color = `rgb(${200+v}, ${200+v}, ${200+v})`;
                    }
                } else {
                    color = COLORS.LAND;
                }
            }
            if (type === 2) color = COLORS.MOUNTAIN;
            if (type === 3) color = COLORS.RIVER;
            if (type === 4) color = COLORS.MAJOR_RIVER;
            if (mapMode === 'climate') {
                color = (CLIMATE_INFO[climateGrid[i]] || CLIMATE_INFO[0]).color;
            }

            // 描画ロジックの分離
            if (mapMode === 'military' && !isDrawing) {
                // 軍事モード: ヒートマップ表示
                const density = militaryGrid[i] || 0;
                
                // ベースとなる地形色 (少し暗め)
                let baseR=26, baseG=42, baseB=58; // WATER
                if (type === 1) { baseR=30; baseG=40; baseB=30; } // LAND
                if (type === 2) { baseR=40; baseG=40; baseB=40; } // MOUNTAIN
                if (type === 3 || type === 4) { baseR=20; baseG=60; baseB=100; } // RIVER

                let militaryColor;
                if (density > 0) {
                    // 相対密度に応じた色 (青 -> 緑 -> 黄 -> 赤)
                    const d = Math.min(1, density);
                    let r, g, b;
                    if (d < 0.25) {
                        r = baseR + (0 - baseR) * (d / 0.25);
                        g = baseG + (255 - baseG) * (d / 0.25);
                        b = baseB + (255 - baseB) * (d / 0.25);
                    } else if (d < 0.5) {
                        r = 0;
                        g = 255;
                        b = 255 - 255 * ((d - 0.25) / 0.25);
                    } else if (d < 0.75) {
                        r = 255 * ((d - 0.5) / 0.25);
                        g = 255;
                        b = 0;
                    } else {
                        r = 255;
                        g = 255 - 255 * ((d - 0.75) / 0.25);
                        b = 0;
                    }
                    militaryColor = `rgb(${Math.floor(r)}, ${Math.floor(g)}, ${Math.floor(b)})`;
                } else {
                    militaryColor = `rgb(${baseR}, ${baseG}, ${baseB})`;
                }
                queueTile(militaryColor, x, y);

            } else if ((mapMode === 'political' || mapMode === 'alliance') && owner !== -1 && !isDrawing) {
                // 政治/同盟モード: 国（または同盟ブロック）の色のみを表示。
                // GRACEFUL_US の国内政治表示だけはタイルごとに政党色を決める。
                if (mapMode === 'political' && activeScenario === 'GRACEFUL_US'
                        && nations.length > 0 && owner === nations[0].id) {
                    const nat = nations[0];
                    let fillColor = nat.color;
                    let bestCity = null;
                    let minDist = Infinity;
                    for (const c of nat.cities) {
                        const dx = (c.tileIdx % width) - x;
                        const dy = Math.floor(c.tileIdx / width) - y;
                        const dist = dx*dx + dy*dy;
                        if (dist < minDist) {
                            minDist = dist;
                            bestCity = c;
                            if (minDist < 10) break;
                        }
                    }
                    if (bestCity && bestCity.partySupport) {
                        let maxSupport = -1;
                        let dominantColor = nat.color;
                        nat.parties.forEach(p => {
                            if (bestCity.partySupport[p.name] > maxSupport) {
                                maxSupport = bestCity.partySupport[p.name];
                                dominantColor = p.color;
                            }
                        });
                        fillColor = dominantColor;
                    }
                    queueTile(fillColor, x, y);
                } else {
                    const fillColor = ownerFillColor(owner);
                    if (fillColor !== null) queueTile(fillColor, x, y);
                    else flushRun();
                }
            } else if (mapMode === 'climate') {
                queueTile(color, x, y);
            } else {
                // 地形モード (または領土なし): 地形の色を表示
                queueTile(color, x, y);

                // 地形モードのみ山や川を表示
                if (type === 2) { // 山
                    flushRun();
                    // Draw mountain peak
                    ctx.fillStyle = "rgba(20,20,20,0.6)";
                    ctx.beginPath();
                    ctx.moveTo(offsetX + x*TILE_SIZE, offsetY + (y+1)*TILE_SIZE);
                    ctx.lineTo(offsetX + (x+0.5)*TILE_SIZE, offsetY + y*TILE_SIZE);
                    ctx.lineTo(offsetX + (x+1)*TILE_SIZE, offsetY + (y+1)*TILE_SIZE);
                    ctx.fill();
                }
                else if (type === 3) { // 川
                    flushRun();
                    ctx.fillStyle = "rgba(100,200,255,0.8)";
                    ctx.fillRect(offsetX + x*TILE_SIZE + TILE_SIZE/3, offsetY + y*TILE_SIZE, TILE_SIZE/3, TILE_SIZE);
                }
                else if (type === 4) { // 大河
                    queueTile("#1f618d", x, y);
                }
            }
        }
    }
    
    flushRun();

    // 国境線の描画 (HOI4スタイル)
    if (!isLightweight && !isDrawing && (mapMode === 'political' || mapMode === 'alliance')) {
        ctx.lineWidth = 2;
        
        // Build relation cache for performance
        const relationCache = {};
        const nationsById = {};
        nations.forEach(n => {
            if (n.isDead) return;
            relationCache[n.id] = { war: new Set(n.atWarWith), allies: new Set(n.allies) };
            nationsById[n.id] = n;
        });

        const getStrokeColor = (o1, o2) => {
            if (o1 === -1 || o2 === -1 || o1 === o2 || o2 === -2) return "rgba(0,0,0,0.5)";
            const r1 = relationCache[o1];
            if (!r1) return "rgba(0,0,0,0.5)";
            if (r1.war.has(o2)) return "#5e0b0b"; // 暗い赤 (War)
            if (r1.allies.has(o2)) return "#064021"; // 暗い緑 (Allies)
            return "rgba(0,0,0,0.5)";
        };

        // 線分ごとに beginPath/stroke すると国境の長さ分だけ描画命令が
        // 増えるので、色と破線の組み合わせごとにまとめて描く。
        const borderGroups = {};
        const addBorderSegment = (dashed, color, x1, y1, x2, y2) => {
            const key = (dashed ? 'd|' : 's|') + color;
            if (!borderGroups[key]) borderGroups[key] = { dashed, color, segs: [] };
            borderGroups[key].segs.push(x1, y1, x2, y2);
        };
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = y * width + x;
                const owner = ownerGrid[i];
                if (owner === -1) continue;

                const rightOwner = (x < width - 1) ? ownerGrid[i + 1] : -2;
                const bottomOwner = (y < height - 1) ? ownerGrid[i + width] : -2;

                // 宗主国とその傀儡国の間（同じ宗主国の傀儡国同士も含む）は
                // 点線、それ以外は実線。
                if (owner !== rightOwner) {
                    addBorderSegment(isPuppetBorder(owner, rightOwner, nationsById),
                        getStrokeColor(owner, rightOwner),
                        offsetX + (x + 1) * TILE_SIZE, offsetY + y * TILE_SIZE,
                        offsetX + (x + 1) * TILE_SIZE, offsetY + (y + 1) * TILE_SIZE);
                }
                if (owner !== bottomOwner) {
                    addBorderSegment(isPuppetBorder(owner, bottomOwner, nationsById),
                        getStrokeColor(owner, bottomOwner),
                        offsetX + x * TILE_SIZE, offsetY + (y + 1) * TILE_SIZE,
                        offsetX + (x + 1) * TILE_SIZE, offsetY + (y + 1) * TILE_SIZE);
                }
            }
        }
        for (const key in borderGroups) {
            const group = borderGroups[key];
            ctx.setLineDash(group.dashed ? [2.5, 2] : []);
            ctx.strokeStyle = group.color;
            ctx.beginPath();
            const segs = group.segs;
            for (let s = 0; s < segs.length; s += 4) {
                ctx.moveTo(segs[s], segs[s + 1]);
                ctx.lineTo(segs[s + 2], segs[s + 3]);
            }
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }

    // 都市の描画
    if (!isLightweight && !isDrawing && (mapMode === 'political' || mapMode === 'alliance')) {
        nations.forEach(n => {
            if (n.isDead) return;
            n.cities.forEach((city, idx) => {
                const cx = city.tileIdx % width;
                const cy = Math.floor(city.tileIdx / width);
                
                if (idx === 0) {
                    // 首都: 星形（地図が回っても星の向きは画面基準で保つ）
                    ctx.save();
                    ctx.translate(offsetX + cx*TILE_SIZE + TILE_SIZE/2, offsetY + cy*TILE_SIZE + TILE_SIZE/2);
                    ctx.rotate(-rot.rad);
                    drawStar(0, 0, 5, TILE_SIZE*0.8, TILE_SIZE*0.4, "#f1c40f");
                    ctx.restore();
                } else {
                    // 都市の影/縁
                    ctx.fillStyle = "rgba(0,0,0,0.5)";
                    ctx.beginPath();
                    ctx.arc(offsetX + cx*TILE_SIZE + TILE_SIZE/2, offsetY + cy*TILE_SIZE + TILE_SIZE/2, TILE_SIZE/2, 0, Math.PI*2);
                    ctx.fill();
                    
                    // 都市本体
                    ctx.fillStyle = "#fff";
                    ctx.beginPath();
                    ctx.arc(offsetX + cx*TILE_SIZE + TILE_SIZE/2, offsetY + cy*TILE_SIZE + TILE_SIZE/2, TILE_SIZE/3, 0, Math.PI*2);
                    ctx.fill();
                }
            });
        });
    }

    // 国名の描画 (HOI4スタイル)
    // 軽量モードでも国名だけは表示する。国境・都市・戦術情報は省略して描画負荷を抑える。
    if (!isDrawing && (mapMode === 'political' || mapMode === 'alliance')) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (mapMode === 'alliance') {
            // 同盟モード: 同盟ブロック名の描画
            alliances.forEach(a => {
                if (a.largestComponentSize > 30) {
                    // 同盟名は国名より少し大きく。領土が広いほど
                    // 大きく、狭いほど小さく（mapLabelFontSize）。
                    const fontSize = mapLabelFontSize(
                        a.largestComponentSize, mapScale, zoomLevel, 1.15);
                    
                    ctx.font = `bold ${fontSize}px "Yu Gothic", "SimHei", "Segoe UI", sans-serif`;
                    const drawX = offsetX + a.visualCentroid.x * TILE_SIZE;
                    const drawY = offsetY + a.visualCentroid.y * TILE_SIZE;
                    
                    ctx.save();
                    ctx.translate(drawX, drawY);
                    ctx.rotate(labelInnerRotationRad(a.visualAngle, rot.rad));
                    ctx.strokeStyle = "rgba(0,0,0,0.8)";
                    ctx.lineWidth = Math.max(3 / mapScale, 2);
                    // 正式名が基本。表示スペース（領土のラベル方向の
                    // 幅）に収まらない場合は、まず文字を小さくして
                    // 正式名を維持し、それでも読める大きさに収まら
                    // ないくらい狭いときだけ略称にする。
                    const formalName = allianceDisplayName(a.name);
                    const spanTiles = a.visualLabelSpan > 0
                        ? a.visualLabelSpan
                        : Math.sqrt(a.largestComponentSize);
                    // visualLabelSpanは重心中心に領土内へ収まる幅で
                    // 保守的なので、少しのはみ出しは許容する。
                    const availableWidth = spanTiles * TILE_SIZE * 1.05;
                    // 文字の下限は画面上で約8px。これより小さく
                    // しないと収まらない場合だけ略称に切り替える。
                    const minFontSize = 8 / (mapScale * zoomLevel);
                    const layout = allianceLabelLayout(
                        ctx.measureText(formalName).width, availableWidth,
                        fontSize, minFontSize, a.labelUseFormal);
                    a.labelUseFormal = layout.useFormal;
                    const label = layout.useFormal ? formalName : allianceShortLabel(a.name);
                    let drawFontSize = fontSize;
                    if (layout.useFormal) {
                        drawFontSize = fontSize * layout.fontScale;
                    } else {
                        // 略称も表示スペースからはみ出す場合は縮める。
                        // ただし読める下限（約8px）よりは小さくしない。
                        const shortWidth = ctx.measureText(label).width;
                        const fitScale = shortWidth > 0
                            ? Math.min(1, availableWidth / shortWidth) : 1;
                        drawFontSize = Math.max(minFontSize, fontSize * fitScale);
                    }
                    if (drawFontSize !== fontSize) {
                        ctx.font = `bold ${drawFontSize}px "Yu Gothic", "SimHei", "Segoe UI", sans-serif`;
                    }
                    ctx.lineWidth = Math.max(2 / (mapScale * zoomLevel), drawFontSize * 0.18);
                    ctx.strokeText(label, 0, 0);
                    ctx.fillStyle = a.color;
                    ctx.fillText(label, 0, 0);
                    ctx.restore();
                }
            });
            // 同盟に属さない主要国も表示
            nations.forEach(n => {
                if (!n.isDead && !n.isPuppet && n.allianceId === -1 && n.largestComponentSize > 50) {
                    const fontSize = mapLabelFontSize(
                        n.largestComponentSize, mapScale, zoomLevel, 1);
                    ctx.font = `bold ${fontSize}px "Yu Gothic", "SimHei", "Segoe UI", sans-serif`;
                    const drawX = offsetX + n.visualCentroid.x * TILE_SIZE;
                    const drawY = offsetY + n.visualCentroid.y * TILE_SIZE;
                    ctx.save();
                    ctx.translate(drawX, drawY);
                    ctx.rotate(labelInnerRotationRad(n.visualAngle, rot.rad));
                    ctx.strokeStyle = "rgba(0,0,0,0.8)";
                    ctx.lineWidth = Math.max(3 / mapScale, 2);
                    ctx.strokeText(n.name, 0, 0);
                    ctx.fillStyle = n.color;
                    ctx.fillText(n.name, 0, 0);
                    ctx.restore();
                }
            });
        } else {
            // 通常モード (政治モードなど)
            nations.forEach(n => {
                // 傀儡国の名前は非表示
                if (n.isPuppet) return;
                
                if (!n.isDead && n.largestComponentSize > 30) {
                    // mapScaleが小さい（ズームアウトしている）ほど、フォントサイズを大きくして視認性を維持
                    const fontSize = mapLabelFontSize(
                        n.largestComponentSize, mapScale, zoomLevel, 1);
                    
                    ctx.font = `bold ${fontSize}px "Yu Gothic", "SimHei", "Segoe UI", sans-serif`;

                    const drawX = offsetX + n.visualCentroid.x * TILE_SIZE;
                    const drawY = offsetY + n.visualCentroid.y * TILE_SIZE;
                    
                    ctx.save();
                    ctx.translate(drawX, drawY);
                    ctx.rotate(labelInnerRotationRad(n.visualAngle, rot.rad));

                    // 文字の縁取り (厚め)
                    ctx.strokeStyle = "rgba(0,0,0,0.8)";
                    ctx.lineWidth = Math.max(3 / mapScale, 2);
                    ctx.strokeText(n.name, 0, 0);
                    
                    // 文字本体
                    ctx.fillStyle = n.color;
                    ctx.fillText(n.name, 0, 0);

                    ctx.restore();
                }
            });
        }

    }

    // 戦術作戦計画と増援ラインの描画 (ズーム時のみ)
    if (!isLightweight) renderTacticalPlans(ctx, offsetX, offsetY);

    // 外枠
    ctx.strokeStyle = "#555";
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX, offsetY, width*TILE_SIZE, height*TILE_SIZE);

    ctx.restore();

}

function handlePolitics(n) {
    if (n.isDead) return;

    ensurePoliticalState(n);
    driftPersonality(n);
    const profile = getRegimeProfile(n);
    // 統治安定度は詳細政体の性格・技術・正統性で決まる。
    n.governance = clamp(profile.gov + (n.tech * 5) + n.legitimacy * 0.08
        + (leaderTraitOf(n)?.governanceBonus || 0), 0, 100);

    // 体制支持率・正統性・国内派閥の年次更新。
    // 支持は安定と統治で回復し、戦争と抑圧で削れる。正統性は支持より
    // ゆっくり動き、反乱・政変の起きやすさに効く。
    {
        const atWar = n.atWarWith.length > 0;
        const supportTarget = clamp(30 + n.stability * 0.38 + n.governance * 0.16
            - (atWar ? 10 : 0) - profile.repression * 8, 2, 96);
        n.regimeSupport = clamp(n.regimeSupport + (supportTarget - n.regimeSupport) * 0.08
            + (Math.random() - 0.5) * 1.2, 0, 100);
        const legitimacyTarget = clamp(n.regimeSupport * 0.62 + n.governance * 0.38
            - profile.repression * 9, 2, 98);
        n.legitimacy = clamp(n.legitimacy + (legitimacyTarget - n.legitimacy) * 0.05, 0, 100);
        const demoShare = regimeExposureShare(n, '民主主義');
        const f = n.factions;
        f.reform += (n.tech * 0.10) + demoShare * 0.55 + (n.regimeSupport < 40 ? 0.30 : -0.05);
        f.conservative += (n.stability > 70 ? 0.22 : -0.12)
            + ((n.sysDetailed.includes('君主') || n.sysDetailed === '神権政治') ? 0.18 : 0);
        f.military += atWar ? 0.55 : -0.18;
        f.populace += (n.stability < 50 ? 0.45 : -0.08) + (atWar ? 0.20 : 0);
        n.factions = normalizeFactions(f, n);
        // 改革派・有能な指導者は正統性・安定をゆっくり押し上げる。
        if (leaderTraitOf(n)?.legitimacyDrift) {
            n.legitimacy = clamp(n.legitimacy + leaderTraitOf(n).legitimacyDrift, 0, 100);
        }
        if (leaderTraitOf(n)?.stabilityDrift) {
            n.stability = clamp(n.stability + leaderTraitOf(n).stabilityDrift, 0, 100);
        }
        // パラノイアな指導者: 粛清と猜疑で安定・支持・正統性が削れ、軍部が肥大する。
        if (n.leaderParanoia) {
            n.stability = clamp(n.stability - 0.9, 0, 100);
            n.regimeSupport = clamp(n.regimeSupport - 0.7, 0, 100);
            n.legitimacy = clamp(n.legitimacy - 0.5, 0, 100);
            const pf = { ...n.factions, military: n.factions.military + 0.8, reform: Math.max(0, n.factions.reform - 0.5) };
            n.factions = normalizeFactions(pf, n);
            if (Math.random() < 0.10) {
                n.stability = clamp(n.stability - 6, 0, 100);
                n.regimeSupport = clamp(n.regimeSupport - 4, 0, 100);
                log(`粛清: ${n.name}の指導者${n.leader}が反逆の疑いで幹部を粛清しました。(安定度: -6)`, "log-war");
                n.addHistory(`粛清: 指導者${n.leader}による幹部粛清`);
            }
        }
    }

    // 傀儡国の自治度・不満と独立判定。
    // 不満は支配期間・文化/宗教差・宗主国の戦争動員・自治の低さで蓄積し、
    // 自治が高いほど・宗主国が安定して強いほど収まる。不満が限界を超えると
    // 独立戦争になり、中程度でも宗主国が弱れば平和的独立があり得る。
    if (n.isPuppet) {
        const master = nations.find(m => m.id === n.masterId);
        if (!master || master.isDead) {
            declareIndependence(n);
        } else if (activeScenario !== 'TOTALLER_KRIEG') {
            const duration = Math.max(0, year - (n.puppetSince || year));
            let delta = 0.25 + Math.min(0.8, duration * 0.02);
            if (n.religion !== master.religion) delta += 0.45;
            if (n.cultureType !== master.cultureType) delta += 0.35;
            if (master.atWarWith.length > 0) delta += 0.7; // 戦争動員の負担
            if (master.stability < 40) delta += 0.6;
            delta -= n.puppetAutonomy * 0.022;
            if (master.stability > 75 && getNationPowerScore(master) > getNationPowerScore(n) * 2.5) {
                delta -= 0.5;
            }
            n.puppetDiscontent = clamp((n.puppetDiscontent ?? 25) + delta, 0, 100);
            // 不満が高いと宗主国は自治を譲歩し、自治は不満を和らげる。
            if (n.puppetDiscontent > 60) {
                n.puppetAutonomy = clamp(n.puppetAutonomy + 0.8, 0, 90);
            } else if (master.stability > 75) {
                n.puppetAutonomy = clamp(n.puppetAutonomy - 0.15, 5, 90);
            }
            const powerRatio = getNationPowerScore(n) / Math.max(1, getNationPowerScore(master));
            const separated = n.cities.length > 0 && master.cities.length > 0
                && continentMap[n.cities[0].tileIdx] !== -1
                && continentMap[master.cities[0].tileIdx] !== -1
                && continentMap[n.cities[0].tileIdx] !== continentMap[master.cities[0].tileIdx];
            if (n.puppetDiscontent >= 85 && powerRatio > 0.3 && Math.random() < 0.10) {
                // 独立戦争: 宣言と同時に宗主国へ開戦する。
                log(`独立戦争: ${n.name}は宗主国${master.name}の支配に耐えかね、武力で独立を勝ち取ろうとしています！`, "log-war");
                n.addHistory(`独立戦争: ${master.name}に対して蜂起`);
                declareIndependence(n);
                n.puppetDiscontent = 30;
                declareWar(n, master, false, true);
            } else {
                let chance = 0;
                if (n.puppetDiscontent > 60) chance += (n.puppetDiscontent - 60) * 0.0006;
                if (master.stability < 35) chance += 0.006;
                if (separated) chance += 0.004;
                if (powerRatio > 0.8) chance += 0.004;
                if (n.stability > 60 && Math.random() < chance) {
                    declareIndependence(n);
                    n.puppetDiscontent = 20;
                }
            }
        }
    }

    // 指導者の交代。任期制は任期満了で選挙・交代し、世襲・終身は
    // 在任が長いほど死去・退位の確率が上がる。
    const tenure = Math.max(0, year - n.leaderSince);
    const leaderChangeChance = profile.term > 0
        ? (tenure >= profile.term ? 0.85 : 0.004)
        : Math.min(0.06, 0.012 + Math.max(0, tenure - 15) * 0.0015);
    if (Math.random() < leaderChangeChance) {
        const oldLeader = n.leader;
        n.leader = n.generateLeaderName();
        n.leaderSince = year;
        n.leaderParanoia = false; // パラノイアは前指導者の性格なので交代で解ける
        n.leaderTrait = rollLeaderTrait(n); // 新指導者の性格（好戦的・改革派・有能・無し）
        const isElection = profile.term > 0 && tenure >= profile.term;
        if ((n.sysDetailed.includes('君主') || n.sovereign === '君主')) n.dynastyGeneration++;
        if (n.sysBroad === '民主主義' && n.parties && n.parties.length > 0) {
            const largest = n.parties.reduce((a, b) => a.support > b.support ? a : b);
            n.leaderParty = largest.name;
        }
        // 継承リスクの高い政体ほど交代時の動揺が大きい。選挙は小さい。
        let stabChange = isElection
            ? Math.floor(Math.random() * 8) - 3
            : Math.floor(Math.random() * 16 - 6 - profile.succession * 16
                + n.legitimacy * 0.06);
        if (n.sysDetailed === "大統領制" && !isElection) stabChange -= 8;
        n.stability = clamp(n.stability + stabChange, 0, 100);
        const how = isElection ? '選挙・任期満了により' : '死去・退位により';
        log(`${n.name}の指導者が${how}${oldLeader}から${n.leader}に交代しました。(安定度: ${stabChange > 0 ? "+" : ""}${stabChange})`, "log-info");
        n.addHistory(`指導者交代: ${oldLeader} -> ${n.leader}`);

        // 継承危機: 世襲・個人支配の大国では、交代が内戦の引き金になる。
        if (!isElection && profile.succession >= 0.75 && n.stability < 45
            && n.tiles.length >= 25 && n.cities.length >= 2
            && activeScenario !== 'TOTALLER_KRIEG'
            && Math.random() < profile.succession * 0.22) {
            triggerSuccessionCivilWar(n);
        }

        // Grand Empire or Large Socialist Nation Succession Crisis
        const isLargeSocialist = n.isSocialist() && n.tiles.length >= 40;

        if ((n.isGrandEmpire || isLargeSocialist) && activeScenario !== 'TOTALLER_KRIEG') {
            let collapseProb = n.isGrandEmpire ? 0.9 : 0.4;
            let civilWarProb = n.isGrandEmpire ? 0.8 : 0.6;
            if (isIsolationistNation(n)) {
                collapseProb *= 0.1;
                civilWarProb *= 0.1;
            }
            
            if (activeScenario === 'QUIET_SPARKS') {
                collapseProb *= 0.1;
                civilWarProb *= 0.2;
            }

            // 大帝国や大規模社会主義国の崩壊 (群雄割拠へ)
            if (Math.random() < collapseProb) {
                triggerImperialCollapse(n);
            } else if (n.cities.length >= 2 && Math.random() < civilWarProb) {
                triggerSuccessionCivilWar(n);
            }
        }
    }

    // 王政国家向けのランダムイベント (共和派の台頭など)
    if ((n.sysDetailed.includes('君主') || n.sovereign === '君主') && Math.random() < 0.002) {
        const events = [
            { msg: "共和派の活動が活発化しています。", stab: -15 },
            { msg: "啓蒙思想が広まり、旧体制への不満が高まっています。", stab: -10 },
            { msg: "宮廷内での権力争いが発生しました。", stab: -12 }
        ];
        const event = events[Math.floor(Math.random() * events.length)];
        n.stability = clamp(n.stability + event.stab, 0, 100);
        log(`${n.name}: ${event.msg} (安定度: ${event.stab})`, "log-war");
    }

    // 安定度の自然変動。政体の性格と体制支持率で回復・疲弊が変わる。
    if (n.atWarWith.length > 0) {
        const stabLoss = 0.34 * profile.war * (isIsolationistNation(n) ? 0.35 : 1)
            * (n.regimeSupport > 65 ? 0.7 : 1);
        n.stability -= stabLoss;
    } else {
        n.stability = Math.min(100, n.stability
            + profile.drift * (0.55 + n.regimeSupport / 90));
    }
    n.stability = clamp(n.stability, 0, 100);

    // 不満度は安定・統治に加え、正統性の低さと抑圧でも増える。
    n.unrest = clamp(100 - n.stability - (n.governance / 2)
        - n.legitimacy * 0.15 + profile.repression * 5, 0, 100);

    // 都市ごとの不満度更新
    n.cities.forEach((city, idx) => {
        let cityUnrest = n.unrest + (Math.random() * 20 - 10);
        // 首都(index 0)からの距離による不満度増加
        if (idx > 0) {
            const capital = n.cities[0];
            const dx = (city.tileIdx % width) - (capital.tileIdx % width);
            const dy = Math.floor(city.tileIdx / width) - Math.floor(capital.tileIdx / width);
            const dist = Math.sqrt(dx*dx + dy*dy);
            cityUnrest += dist / 5;

            // 海を隔てている場合のペナルティ (非常に大きい)
            if (continentMap[city.tileIdx] !== -1 && continentMap[capital.tileIdx] !== -1 && continentMap[city.tileIdx] !== continentMap[capital.tileIdx]) {
                cityUnrest += 25; 
            }
        }
        city.unrest = clamp(cityUnrest, 0, 100);
    });

    // 反乱クールダウンの消化
    if (n.rebellionCooldown > 0) n.rebellionCooldown--;

    // 都市単位の内戦判定
    let rebellingCities = [];
    if (n.rebellionCooldown === 0 && n.cities.length > 0) {
        n.cities.forEach(city => {
            // 共和制(民主主義)の国は反乱確率を極端に下げる (0.005 -> 0.00005)
            // また、必要な不満度も引き上げる (75 -> 90)
            // 不満が閾値を超えた分だけ確率が逓増する（圧力の蓄積）。
            // 閾値ちょうどでは従来水準、+25で約10倍になる。
            let rebelChance = (n.sysBroad === '民主主義') ? 0.00005 : 0.005;
            rebelChance *= 1 + Math.max(0, city.unrest - 75) * 0.36;
            // 正統性が高いほど反乱は起きにくく、抑圧は表面化を遅らせる。
            rebelChance *= Math.max(0.25, 1.45 - n.legitimacy / 90)
                * (1 - profile.repression * 0.45)
                * (0.7 + n.factions.populace / 60);
            if (isIsolationistNation(n)) rebelChance *= 0.1;
            let unrestThreshold = (n.sysBroad === '民主主義') ? 90 : 75;
            unrestThreshold -= (50 - n.legitimacy) * 0.15;
            if (isIsolationistNation(n)) unrestThreshold = Math.min(100, unrestThreshold + 10);

            if (activeScenario === 'QUIET_SPARKS') {
                rebelChance /= 20;
                unrestThreshold = Math.min(100, unrestThreshold + 10);
            }

            if (city.unrest > unrestThreshold && Math.random() < rebelChance) {
                rebellingCities.push(city);
            }
        });
    }

    if (rebellingCities.length > 0) {
        // 周囲の不満が高い都市も誘い込む
        n.cities.forEach(city => {
            if (!rebellingCities.includes(city) && city.unrest > 50) {
                let isNear = rebellingCities.some(rc => {
                    const dx = (city.tileIdx % width) - (rc.tileIdx % width);
                    const dy = Math.floor(city.tileIdx / width) - Math.floor(rc.tileIdx / width);
                    return Math.sqrt(dx*dx + dy*dy) < 30;
                });
                if (isNear && Math.random() < 0.5) rebellingCities.push(city);
            }
        });
        triggerCityRebellion(n, rebellingCities);
    }

    // 政変の判定。軍部派閥が強く正統性が低いほど起きやすい。
    let coupThreshold = (n.sysBroad === '民主主義') ? 40 : 50; // 民主制は崩壊しにくい
    coupThreshold += (n.factions.military - 25) * 0.18 - (n.legitimacy - 55) * 0.12;
    let coupChance = (n.sysBroad === '民主主義') ? 0.0005 : 0.002;
    coupChance *= Math.max(0.2, 1.5 - n.legitimacy / 80)
        * (0.65 + n.factions.military / 55);
    if (isIsolationistNation(n)) coupChance *= 0.2;
    if (isIsolationistNation(n)) coupThreshold -= 10;

    if (activeScenario === 'QUIET_SPARKS') {
        coupChance /= 10;
        coupThreshold -= 10;
    }

    // 安定度が閾値を下回った分だけ政変確率が逓増する。
    // 閾値付近では従来水準、安定度10水準では年数%（平均20〜40年）になる。
    if (n.stability < coupThreshold) {
        coupChance *= 1 + (coupThreshold - n.stability) * 0.22;
        if (n.stability < 20) coupChance *= 1.5;
        if (n.legitimacy < 25) coupChance *= 1.3;
    }
    if (n.stability < coupThreshold && Math.random() < coupChance) {
        // 徹底抗戦モードの枢軸国・連合国は政変不可
        if (activeScenario === 'TOTALLER_KRIEG' && (n.name === '枢軸国' || n.name === '連合国')) return;

        const oldName = n.name;
        const oldGov = n.sysDetailed;
        const inheritedBaseName = n.baseName;
        
        // 政変の行き先は国内派閥で決まる。改革派が強ければ臨時政府を
        // 経て民主化へ、軍部が強ければ軍事政権、前近代なら貴族の台頭。
        let nextDetailed, nextSovereign;
        if (isDemocracyAwakened && n.factions.reform >= 32 && Math.random() < 0.55) {
            nextDetailed = '臨時政府'; nextSovereign = '国民';
        } else if (n.tech < 2 && n.factions.conservative >= 38 && Math.random() < 0.4) {
            nextDetailed = '貴族寡頭制'; nextSovereign = '貴族議会';
        } else if (n.tech >= 2 && Math.random() < 0.22) {
            nextDetailed = '一党優位制'; nextSovereign = '党';
        } else if (n.factions.military >= 32 || Math.random() > 0.5) {
            nextDetailed = '軍事評議会制'; nextSovereign = '軍部';
        } else {
            nextDetailed = '個人独裁制'; nextSovereign = '独裁者';
        }
        applyRegimeChange(n, '権威主義', nextDetailed, nextSovereign,
            { stabilityDelta: -30, legitimacyDelta: -18 });
        log(`${oldName}で政変が発生！ ${oldGov}から${n.sysDetailed}へ体制が変わり、${n.name}となりました。`, "log-war");
        n.addHistory(`政変: ${oldGov} -> ${n.sysDetailed} (${oldName} -> ${n.name})`);

        // 新政権は旧政権の戦争目的をそのまま継承しない。戦況に応じて停戦を優先する。
        settleWarsAfterCoup(n);
    }

    // 民主制への移行。改革派の強さ・周辺民主国の割合（民主化の波）・
    // 政体の改革しやすさで確率と必要な安定度が変わる。
    const demoShare = regimeExposureShare(n, '民主主義');
    const demoBase = isDemocracyDefeated ? 0.00005 : 0.001;
    const demoChance = Math.min(0.03, demoBase * (leaderTraitOf(n)?.reformMul || 1)
        * (0.35 + n.factions.reform / 22)
        * (1 + demoShare * 2.2)
        * (0.35 + profile.reform)
        * (n.tech >= 4 ? 1.5 : 1));
    // 改革派が強い国は、安定度がやや低くても民主化圧力が表面化する。
    const demoStabilityNeed = (demoShare >= 0.4 ? 68 : 80)
        - Math.max(0, (n.factions.reform - 35)) * 0.35;
    if (isDemocracyAwakened && n.sysBroad !== '民主主義' && n.tech >= 3
        && n.stability > demoStabilityNeed && Math.random() < demoChance) {
        if (activeScenario === 'TOTALLER_KRIEG' && n.name === '枢軸国') return;
        const oldName = n.name;
        const roll = Math.random();
        const nextDetailed = n.tech >= 4 && roll < 0.08 ? '直接民主制'
            : roll < 0.48 ? '議院内閣制'
            : roll < 0.72 ? '大統領制'
            : roll < 0.88 ? '半大統領制' : '二元代表制';
        n.regimeNumber++;
        applyRegimeChange(n, '民主主義', nextDetailed, '国民', {
            ecoIdeology: Math.random() < 0.5 ? '自由放任主義' : '混合経済',
            stabilityDelta: 3, legitimacyDelta: 12, supportDelta: 8
        });
        log(`${oldName}は近代化に伴い民主化し、${n.name}となりました。`, "log-peace");
        n.addHistory(`民主化: ${oldName} -> ${n.name}`);
    }

    // 段階的改革。安定した権威主義国が、革命でなく制度改革で
    // 立憲化・寡頭化・一党優位化へ進む経路。民主主義の目覚め前は
    // 立憲君主制には進めない（島国の先行立憲化だけが例外）。
    if (n.sysBroad === '権威主義' && n.tech >= 2 && n.stability > 65
        && n.factions.reform >= 26
        && Math.random() < 0.0016 * (0.4 + profile.reform) * (n.factions.reform / 30)
            * (leaderTraitOf(n)?.reformMul || 1)) {
        const reformMap = {
            '絶対君主制': isDemocracyAwakened ? ['立憲君主制', '君主'] : ['選挙君主制', '君主'],
            '選挙君主制': isDemocracyAwakened ? ['立憲君主制', '君主'] : null,
            '貴族寡頭制': isDemocracyAwakened ? ['立憲君主制', '君主'] : ['選挙君主制', '君主'],
            '部族連合制': ['貴族寡頭制', '貴族議会'],
            '個人独裁制': ['一党優位制', '党'],
            '軍事評議会制': ['一党優位制', '党']
        };
        const next = reformMap[n.sysDetailed];
        if (next) {
            const oldName = n.name;
            const oldGov = n.sysDetailed;
            applyRegimeChange(n, '権威主義', next[0], next[1],
                { stabilityDelta: 2, legitimacyDelta: 8, supportDelta: 5 });
            log(`${oldName}で政治改革が進み、${oldGov}から${next[0]}へ移行しました。`, "log-peace");
            n.addHistory(`政治改革: ${oldGov} -> ${next[0]} (${oldName} -> ${n.name})`);
        }
    }

    // 民主主義の後退（反動）。不安定・低支持・軍部台頭で民主制が崩れる。
    if (n.sysBroad === '民主主義' && (n.stability < 45 || n.regimeSupport < 30)
        && Math.random() < 0.0012 * (0.6 + n.factions.military / 40)
            * (n.atWarWith.length > 0 ? 1.8 : 1)) {
        if (!(activeScenario === 'TOTALLER_KRIEG' && n.name === '連合国')) {
            const oldName = n.name;
            const oldGov = n.sysDetailed;
            const militaryTakeover = n.factions.military >= 34;
            applyRegimeChange(n, '権威主義',
                militaryTakeover ? '軍事評議会制' : '一党優位制',
                militaryTakeover ? '軍部' : '党',
                { stabilityDelta: -12, legitimacyDelta: -15 });
            log(`${oldName}で民主主義が後退し、${oldGov}から${n.sysDetailed}へ移行しました。`, "log-war");
            n.addHistory(`民主主義の後退: ${oldGov} -> ${n.sysDetailed} (${oldName} -> ${n.name})`);
        }
    }

    // 臨時・革命政府の定着。数年で民主制か権威主義へ落ち着く。
    if (['臨時政府', '革命政府', '暫定政府', '暫定統治機構'].includes(n.sysDetailed)
        && year - n.regimeSince >= 2 && Math.random() < 0.30) {
        const oldName = n.name;
        if (isDemocracyAwakened && n.factions.reform >= n.factions.military) {
            n.regimeNumber++;
            applyRegimeChange(n, '民主主義', '議院内閣制', '国民',
                { stabilityDelta: 5, legitimacyDelta: 10 });
            log(`${oldName}の臨時体制が終わり、民主制の${n.name}が成立しました。`, "log-peace");
            n.addHistory(`臨時政府から民主化: ${oldName} -> ${n.name}`);
        } else {
            applyRegimeChange(n, '権威主義', '一党優位制', '党',
                { stabilityDelta: -5, legitimacyDelta: -5 });
            log(`${oldName}の臨時体制は権威主義の${n.name}へ固まりました。`, "log-war");
            n.addHistory(`臨時政府の権威主義化: ${oldName} -> ${n.name}`);
        }
    }

    // 孤立主義の島国の先行立憲化・共和化
    // 「民主主義の目覚め」前でも、海に守られて王権が肥大化しにくい
    // 孤立主義の島国だけは、大陸の国に先駆けて立憲化しうる
    // (イギリスのマグナ・カルタ、アイスランドのアルシングのような前例)。
    if (!isDemocracyAwakened
        && n.sysBroad === '権威主義'
        && n.sysDetailed !== '立憲君主制'
        && n.stability > 70
        && isIsolationistNation(n)
        && Math.random() < 0.0005
        && n.isIslandNation()) {
        // 徹底抗戦モードの枢軸国は対象外
        if (!(activeScenario === 'TOTALLER_KRIEG' && n.name === '枢軸国')) {
            const oldName = n.name;
            const oldGov = n.sysDetailed;
            const inheritedBaseName = n.baseName;

            if (Math.random() < 0.2) {
                // 共和化: 王家断絶などを機に、議会が元首を選ぶ体制へ
                n.sysBroad = '民主主義';
                n.sysDetailed = '議院内閣制';
                n.sovereign = '国民';
                n.regimeNumber++;
                n.generateParties();
                n.govType = n.sysDetailed;
                if (isFixedProperNamesEnabled && inheritedBaseName) n.baseName = inheritedBaseName;
                n.updateName();
                log(`${oldName}は大陸の国々に先駆けて共和制へ移行し、${n.name}となりました。`, "log-peace");
                n.addHistory(`先行共和化: ${oldGov} -> 共和制 (${oldName} -> ${n.name})`);
            } else {
                // 立憲化: 君主は残るが、議会と憲法で王権を縛る
                n.sysDetailed = '立憲君主制';
                n.sovereign = '君主';
                n.govType = n.sysDetailed;
                if (isFixedProperNamesEnabled && inheritedBaseName) n.baseName = inheritedBaseName;
                n.updateName();
                log(`${oldName}は大陸の国々に先駆けて立憲君主制へ移行し、${n.name}となりました。`, "log-peace");
                n.addHistory(`先行立憲化: ${oldGov} -> 立憲君主制 (${oldName} -> ${n.name})`);
            }
            n.aiDoctrine = 'DIPLOMATIC';
            n.stability = Math.min(100, n.stability + 5);
            showEventModal({
                title: n.sysBroad === '民主主義' ? "島国の先行共和化" : "島国の先行立憲化",
                category: "思想の誕生",
                icon: "🏝️",
                description: `海に守られた孤立主義の島国 ${oldName} が、大陸の国々に先駆けて${n.sysBroad === '民主主義' ? '共和制' : '立憲君主制'}へ移行しました。王権の肥大化を防ぐ島の地理が、世界に先んじた政治改革を生んだのです。`,
                details: `発生年: 第${year}年 | ${oldGov} -> ${n.sysDetailed}`,
                themeColor: "#00f0ff",
                themeGlow: "rgba(0, 240, 255, 0.4)",
                themeBg: "rgba(0, 240, 255, 0.12)"
            });
        }
    }

    // 社会主義への移行
    const socChance = (isSocialismDefeated ? 0.00005 : 0.001)
        * (0.4 + n.factions.populace / 28) * Math.max(0.3, 1.5 - n.legitimacy / 75);
    if (isSocialismSprouted && n.sysDetailed !== '前衛党独裁' && n.tech >= 2 && n.stability < 40 && Math.random() < socChance) {
        // 徹底抗戦モードの枢軸国・連合国は革命不可
        if (activeScenario === 'TOTALLER_KRIEG' && (n.name === '枢軸国' || n.name === '連合国')) return;

        const oldName = n.name;
        applyRegimeChange(n, '全体主義', '前衛党独裁', '党', {
            ecoIdeology: '計画経済', stabilityDelta: 30, legitimacyDelta: 5
        });
        log(`${oldName}で社会主義革命が発生し、${n.name}となりました。`, "log-war");
        n.addHistory(`社会主義革命: ${oldName} -> ${n.name}`);
    }

    // 神権革命。前近代で保守派が強く正統性が崩れた国では、宗教勢力が
    // 権力を握ることがある。
    if (n.sysDetailed !== '神権政治' && n.tech < 3 && n.stability < 38
        && n.factions.conservative >= 36 && Math.random() < 0.0006) {
        const oldName = n.name;
        applyRegimeChange(n, '全体主義', '神権政治', '宗教指導者',
            { stabilityDelta: 12, legitimacyDelta: 0 });
        log(`${oldName}で宗教勢力が台頭し、神権政治の${n.name}となりました。`, "log-war");
        n.addHistory(`神権革命: ${oldName} -> ${n.name}`);
    }

    // 平和的独立 (低確率)
    if (n.stability < 60 && n.cities.length > 2) {
        // 首都以外で不満が高い都市が対象
        const potentialCities = n.cities.filter((c, i) => i > 0 && c.unrest > 80);
        potentialCities.forEach(city => {
            if (Math.random() < 0.001) { // 非常に低確率
                grantIndependence(n, city);
            }
        });
    }

    // 反乱軍の正統化
    if (n.isRebel && n.stability > 70 && n.tiles.length > 25 && Math.random() < 0.01) {
        n.isRebel = false;
        const oldName = n.name;
        
        // システムを再構築
        const system = generatePoliticalSystem(n.tech);
        n.sysBroad = system.sysBroad;
        n.sysDetailed = system.sysDetailed;
        n.sovereign = system.sovereign;
        n.stateStruct = system.stateStruct;
        n.ecoIdeology = system.ecoIdeology;
        n.govType = n.sysDetailed;

        n.updateName();
        log(`${oldName}は安定した統治を確立し、${n.name}として国家の正統性を主張し始めました。`, "log-peace");
        n.addHistory(`正統化: ${oldName} -> ${n.name}`);
    }

    // 政党支持率の変動と記録 (民主主義国向け、USシナリオのメイン国以外)
    const isUSMain = (activeScenario === 'GRACEFUL_US' && n.id === nations[0].id);
    if (n.sysBroad === '民主主義' && n.parties && n.parties.length > 0 && !isUSMain) {
        // 支持率のランダム変動
        n.parties.forEach(p => {
            p.support += (Math.random() - 0.5) * 2.0;
            p.support = Math.max(0, p.support);
        });
        
        // 正規化
        let total = n.parties.reduce((sum, p) => sum + p.support, 0);
        if (total > 0) {
            n.parties.forEach(p => p.support = (p.support / total) * 100);
        }

        // 議席更新 (簡易)
        let remaining = n.parliamentSize;
        n.parties.forEach(p => {
            p.seats = Math.floor((p.support / 100) * n.parliamentSize);
            remaining -= p.seats;
        });
        // 最大政党に余りを付与
        let largest = n.parties.reduce((prev, curr) => prev.support > curr.support ? prev : curr);
        largest.seats += remaining;

        // 履歴記録 (1年に1回)
        if (!n.lastHistoryYear) n.lastHistoryYear = 0;
        if (year > n.lastHistoryYear) {
            n.lastHistoryYear = year;
            let historyEntry = { year: year, parties: [] };
            n.parties.forEach(p => {
                historyEntry.parties.push({ name: p.name, color: p.color, support: p.support });
            });
            pushCappedHistory(n.supportHistory, historyEntry, SUPPORT_HISTORY_LIMIT);
        }
    }

    // 追い詰められた宗主国による緊急併合 (生存戦略)
    if (!n.isPuppet && (n.tiles.length < 15 || n.cities.length === 0) && !n.isDead) {
        const myPuppet = nations.find(p => p.isPuppet && p.masterId === n.id && !p.isDead);
        if (myPuppet) {
            // 全土併合
            log(`緊急事態: 追い詰められた${n.name}は、国家存続のために傀儡国である${myPuppet.name}を緊急併合しました！`, "log-war");
            n.addHistory(`緊急併合: ${myPuppet.name}を併合`);
            
            // タイルの移動
            const puppetTiles = [...myPuppet.tiles];
            puppetTiles.forEach(tileIdx => {
                ownerGrid[tileIdx] = n.id;
                n.tiles.push(tileIdx);
            });
            myPuppet.tiles = [];

            // 都市の移動
            myPuppet.cities.forEach(city => {
                city.nationId = n.id;
                n.cities.push(city);
            });
            myPuppet.cities = [];

            // 傀儡国消滅
            myPuppet.isDead = true;
            myPuppet.pop = 0; // 人口も吸収すべきだが簡易的に0に
            
            // 安定度回復
            n.stability = Math.min(100, n.stability + 30);
        }
    }
}

function declareIndependence(n) {
    if (!n.isPuppet) return;
    
    const oldName = n.name;
    const oldMasterId = n.masterId;
    
    n.isPuppet = false;
    n.masterId = -1;
    n.updateName();
    
    const master = nations.find(m => m.id === oldMasterId);
    if (master && !master.isDead) {
        log(`独立宣言: ${oldName}は${master.name}からの独立を宣言し、${n.name}となりました。`, "log-peace");
        master.addHistory(`独立: ${n.name}が独立`);
        n.addHistory(`独立: ${master.name}より独立`);
        
        // 宗主国との関係悪化
        if (master.relations[n.id] !== undefined) master.relations[n.id] -= 50;
        else master.relations[n.id] = -50;
        
        if (n.relations[master.id] !== undefined) n.relations[master.id] -= 50;
        else n.relations[master.id] = -50;
        
        // 安定度上昇 (独立の高揚感)
        n.stability = Math.min(100, n.stability + 10);
    } else {
        log(`独立回復: 宗主国の消滅または不在に伴い、${oldName}は${n.name}として主権を回復しました。`, "log-peace");
        n.addHistory(`主権回復: 宗主国消滅による`);
    }
}

/**
 * 自然な国境生成 (Dijkstra法による領土拡張)
 */
function getNaturalTerritory(ownerId, seedIndices, targetCount) {
    const claimed = new Set();
    // 簡易優先度付きキュー (コスト順にソート)
    let frontier = []; 
    const visitedCost = new Map(); // idx -> cost

    seedIndices.forEach(idx => {
        frontier.push({idx: idx, cost: 0});
        visitedCost.set(idx, 0);
    });

    while (frontier.length > 0 && claimed.size < targetCount) {
        // コストが低い順に取り出す (末尾からpopするために降順ソート)
        frontier.sort((a, b) => b.cost - a.cost);
        const current = frontier.pop();
        
        if (claimed.has(current.idx)) continue;
        claimed.add(current.idx);

        const cx = current.idx % width;
        const cy = Math.floor(current.idx / width);
        const neighbors = [[0,1],[0,-1],[1,0],[-1,0]];
        // 方向バイアスを避けるためシャッフル
        neighbors.sort(() => Math.random() - 0.5);

        for (const [dx, dy] of neighbors) {
            const nx = cx + dx;
            const ny = cy + dy;
            
            if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                const nIdx = ny * width + nx;
                
                // 同じ国の領土であり、未取得の場合のみ
                if (ownerGrid[nIdx] === ownerId && !claimed.has(nIdx)) {
                    let moveCost = 1 + Math.random(); // 基礎コスト + ランダム性
                    
                    const type = grid[nIdx];
                    const prevType = grid[current.idx];

                    // 地形コスト
                    if (type === 2) moveCost += 50; // 山岳は非常に越えにくい
                    if (type === 3) moveCost += 4; // 川は越えにくい
                    if (type === 4) moveCost += 12; // 大河は非常に越えにくい
                    if ((prevType === 3 || prevType === 4) && (type !== 3 && type !== 4)) moveCost += 6; // 川渡りコスト

                    const newCost = current.cost + moveCost;
                    
                    if (!visitedCost.has(nIdx) || newCost < visitedCost.get(nIdx)) {
                        visitedCost.set(nIdx, newCost);
                        frontier.push({idx: nIdx, cost: newCost});
                    }
                }
            }
        }
    }
    
    return Array.from(claimed);
}

function grantIndependence(n, city) {
    if (activeScenario === 'TOTALLER_KRIEG') return;

    const newNation = new Nation();
    inheritIsolationism(n, newNation);
    inheritNameCulture(newNation, n);

    // 都市名を冠した国名。基本名自体も都市名にしておき、後で体制名が
    // 変わっても親国の名前に戻らない（土地に根ざした名前が続く）ようにする。
    const prefix = city.name.substring(0, city.name.length - 1); // "市"などを取る
    newNation.baseName = isLivingBaseNameTaken(prefix, newNation.id)
        ? (variantBaseName(prefix, city.tileIdx, n.centroid?.x, n.centroid?.y, newNation.cultureType, newNation.id) || prefix)
        : prefix;
    let proposedName = newNation.baseName + (isDemocracyAwakened ? "共和国" : "王国");
    
    // Ensure uniqueness
    if (isNationNameTaken(proposedName)) {
        // proposedName is always "XXX共和国/王国" here, so we use Nth regime/numbering format
        let counter = 2;
        let finalName = proposedName;
        while(true) {
            let nextName = isDemocracyAwakened ? (proposedName + "第" + counter + "政") : (proposedName + " (" + counter + ")");
            if (!isNationNameTaken(nextName)) {
                finalName = nextName;
                break;
            }
            counter++;
            if (counter > 100) break;
        }
        newNation.name = finalName;
    } else {
        newNation.name = proposedName;
    }

    const system = generatePoliticalSystem(n.tech);
    if (isDemocracyAwakened) {
        newNation.sysBroad = '民主主義';
        newNation.sysDetailed = '議院内閣制';
        newNation.sovereign = '国民';
        newNation.generateParties();
    } else {
        newNation.sysBroad = '権威主義';
        newNation.sysDetailed = '絶対君主制';
        newNation.sovereign = '君主';
    }
    newNation.stateStruct = '単一国家';
    newNation.ecoIdeology = n.ecoIdeology;
    newNation.govType = newNation.sysDetailed;
    
    newNation.color = `hsl(${Math.random()*360}, 60%, 60%)`;
    newNation.tech = n.tech;
    newNation.religion = n.religion;
    if (isFixedProperNamesEnabled && fixedProperNamePool.length > 0) {
        // 独立する都市の土地に属する固定名だけを使う。無ければ都市名由来のまま。
        const fixedName = getFixedProperName(newNation.id, city.tileIdx);
        if (fixedName) newNation.baseName = fixedName;
        newNation.updateName();
    }

    // 領土と都市の委譲 (自然な国境)
    const targetSize = 130;
    const rebelTiles = getNaturalTerritory(n.id, [city.tileIdx], targetSize);
    const rebelTileSet = new Set(rebelTiles);

    rebelTiles.forEach(idx => {
        ownerGrid[idx] = newNation.id;
        newNation.tiles.push(idx);
    });
    n.tiles = n.tiles.filter(t => !rebelTileSet.has(t));
    
    city.nationId = newNation.id;
    newNation.cities.push(city);
    n.cities = n.cities.filter(c => c !== city);

    // 人口・兵力の分配
    const ratio = 1 / (n.cities.length + 1); // 簡易計算
    newNation.pop = Math.floor(n.pop * ratio);
    n.pop = Math.max(0, n.pop - newNation.pop);
    newNation.soldiers = Math.floor(n.soldiers * ratio * 0.5); // 兵力は少なめ
    n.soldiers = Math.max(0, n.soldiers - newNation.soldiers);

    if (newNation.tiles.length > 0) {
        nations.push(newNation);
        
        // 良好な関係でスタート
        n.relations[newNation.id] = 50;
        newNation.relations[n.id] = 50;
        
        rememberRegionName(newNation, city.tileIdx);
        log(`平和的独立: ${n.name}から${city.name}が分離し、${newNation.name}として独立しました。`, "log-peace");
        n.addHistory(`独立承認: ${newNation.name}`);
        newNation.addHistory(`独立: ${n.name}から分離独立`);
        
        // 安定度少し回復（厄介払いができたため）
        n.stability = Math.min(100, n.stability + 5);

        // 独立承認後、本国に残った別大陸の飛び地を近隣国へ整理売却する。
        sellIsolatedEnclaves("独立承認");
    }
}

function triggerCityRebellion(n, cities) {
    if (activeScenario === 'TOTALLER_KRIEG') return;

    // 反乱軍の生成
    const rebel = new Nation();
    inheritIsolationism(n, rebel);
    inheritNameCulture(rebel, n);
    rebel.baseName = n.baseName;
    rebel.isRebel = true;

    // 反乱軍の政治体制
    rebel.ecoIdeology = n.ecoIdeology;
    rebel.stateStruct = '単一国家';

    if (n.sysBroad === '民主主義') {
         // 民主制からの反乱 -> 軍事クーデターや革命
         rebel.sysBroad = '権威主義';
         rebel.sysDetailed = '軍事評議会制';
         rebel.sovereign = '軍部';
    } else {
         // 権威主義からの反乱
         if (isDemocracyAwakened) {
             // 民主化革命
             rebel.sysBroad = '民主主義';
             rebel.sysDetailed = '革命政府';
             rebel.sovereign = '国民';
         } else {
             // 別の君主を立てるか軍が掌握
             rebel.sysBroad = '権威主義';
             rebel.sysDetailed = Math.random() < 0.5 ? '絶対君主制' : '軍事評議会制';
             rebel.sovereign = rebel.sysDetailed === '絶対君主制' ? '君主' : '軍部';
         }
    }
    rebel.govType = rebel.sysDetailed;

    // かっこいい反乱軍の名称生成
    let rebelTypes = [
        { name: "臨時政府", gov: "臨時政府", type: "DEMO" },
        { name: "立憲派", gov: "革命政府", type: "DEMO" },
        { name: "正統政府", gov: "正統政府", type: "OTHER" },
        { name: "救国戦線", gov: "軍事評議会制", type: "OTHER" },
        { name: "人民委員会", gov: "革命政府", type: "SOC" },
        { name: "暫定政府", gov: "暫定政府", type: "DEMO" },
        { name: "暫定統治機構", gov: "暫定統治機構", type: "OTHER" }
    ];
    if (!isDemocracyAwakened) {
        rebelTypes = rebelTypes.filter(t => t.type !== "DEMO");
    }
    if (!isSocialismSprouted) {
        rebelTypes = rebelTypes.filter(t => t.type !== "SOC");
    }
    
    // 特別な名称: 共和国第n政 (親が民主制の場合)
    if (isDemocracyAwakened && n.sysBroad === '民主主義' && Math.random() < 0.4) {
        rebel.sysBroad = '民主主義';
        rebel.sysDetailed = n.sysDetailed;
        rebel.sovereign = '国民';
        rebel.regimeNumber = n.regimeNumber + 1;
        rebel.govType = rebel.sysDetailed;
        rebel.generateParties();
        rebel.updateName();
    } else {
        const type = rebelTypes[Math.floor(Math.random() * rebelTypes.length)];
        rebel.sysDetailed = type.gov;
        // Adjust broad/sovereign for special types
        if (type.type === "SOC") {
            rebel.sysBroad = '全体主義';
            rebel.sysDetailed = '前衛党独裁';
            rebel.sovereign = '党';
            rebel.ecoIdeology = '計画経済';
        } else if (type.gov === '革命政府' || type.gov === '臨時政府' || type.gov === '暫定政府') {
            rebel.sysBroad = '民主主義';
            rebel.sovereign = '国民';
            if (isDemocracyAwakened) rebel.generateParties();
        } else if (type.gov === '軍事評議会制' || type.gov === '暫定統治機構') {
            rebel.sysBroad = '権威主義';
            rebel.sovereign = '軍部';
        } else if (type.gov === '正統政府') {
            rebel.sysBroad = n.sysBroad;
            rebel.sovereign = n.sovereign;
        }
        rebel.govType = rebel.sysDetailed;

        // 都市名を冠した名称にする (最初の都市)
        const prefix = cities[0].name.substring(0, cities[0].name.length - 1);
        let proposedName = prefix + type.name;

        // Ensure uniqueness
        if (isNationNameTaken(proposedName, rebel.id)) {
            let counter = 2;
            let finalName = proposedName;
            while(true) {
                let nextName = proposedName + " (" + counter + ")";
                if (!isNationNameTaken(nextName, rebel.id)) {
                    finalName = nextName;
                    break;
                }
                counter++;
                if (counter > 100) break;
            }
            rebel.name = finalName;
        } else {
            rebel.name = proposedName;
        }
    }

    rebel.rebellionCooldown = 40; // 建国直後の再反乱を抑える（旧200年は長すぎた）
    n.rebellionCooldown = 25; // 親国も一定期間再発防止（旧200年から短縮）
    rebel.color = `hsl(${Math.random()*360}, 80%, 40%)`;
    rebel.tech = n.tech;
    rebel.religion = n.religion;
    if (isFixedProperNamesEnabled && fixedProperNamePool.length > 0) {
        // 蜂起した都市の土地に属する固定名だけを使う。無ければ都市名由来のまま。
        const fixedName = getFixedProperName(rebel.id, cities[0] && cities[0].tileIdx);
        if (fixedName) rebel.baseName = fixedName;
        rebel.updateName();
    }
    
    // 領土と都市の委譲 (自然な国境)
    const targetPerCity = 130;
    const totalTarget = cities.length * targetPerCity;
    const seedIndices = cities.map(c => c.tileIdx);
    
    const rebelTiles = getNaturalTerritory(n.id, seedIndices, totalTarget);
    const rebelTileSet = new Set(rebelTiles);

    rebelTiles.forEach(idx => {
        ownerGrid[idx] = rebel.id;
        rebel.tiles.push(idx);
    });
    n.tiles = n.tiles.filter(t => !rebelTileSet.has(t));

    // 都市の所属変更
    cities.forEach(city => {
        city.nationId = rebel.id;
        rebel.cities.push(city);
    });
    n.cities = n.cities.filter(c => !cities.includes(c));

    // 兵力と人口の分配
    const ratio = cities.length / (n.cities.length + cities.length);
    rebel.pop = Math.floor(n.pop * ratio);
    n.pop = Math.floor(n.pop - rebel.pop);
    rebel.soldiers = Math.floor(n.soldiers * ratio * 0.8);
    n.soldiers = Math.floor(n.soldiers - rebel.soldiers);

    if (rebel.tiles.length > 0) {
        nations.push(rebel);
        declareWar(n, rebel, true);
        log(`${n.name}で内戦が発生！ ${cities.map(c => c.name).join('、')}が${rebel.name}として蜂起しました。`, "log-war");
        n.addHistory(`内戦勃発: ${rebel.name}が蜂起`);
        rebel.addHistory(`蜂起: ${n.name}に対し反乱を開始`);
        n.stability = Math.max(0, n.stability - 20);
    }
}

function triggerSuccessionCivilWar(n) {
    // Create the pretender nation
    const rebel = new Nation();
    inheritIsolationism(n, rebel);
    inheritNameCulture(rebel, n);
    rebel.baseName = n.baseName;
    rebel.isRebel = false; // Claims to be legitimate
    
    rebel.isGrandEmpire = n.isGrandEmpire;
    rebel.sysBroad = n.sysBroad;
    rebel.sysDetailed = n.sysDetailed;
    rebel.sovereign = n.sovereign;
    rebel.stateStruct = n.stateStruct;
    rebel.ecoIdeology = n.ecoIdeology;
    rebel.govType = n.govType;
    rebel.tech = n.tech;
    rebel.religion = n.religion;
    rebel.color = `hsl(${Math.random()*360}, 100%, 30%)`; // Another dark color
    
    // Name handling - collision logic will handle uniqueness
    rebel.updateName();
    
    if (n.cities.length < 2) return; // Cannot split if limited cities
    
    // Pick a second capital (furthest from current capital)
    const capital = n.cities[0];
    let bestCity = null;
    let maxDist = -1;
    
    n.cities.forEach(c => {
        if (c === capital) return;
        const dist = getDistSq(c.tileIdx, capital.tileIdx);
        if (dist > maxDist) {
            maxDist = dist;
            bestCity = c;
        }
    });
    
    if (!bestCity) return;
    
    // Assign cities closer to rebel capital to rebel
    const rebelCities = [];
    const loyalCities = [capital];
    
    n.cities.forEach(c => {
        if (c === capital || c === bestCity) return;
        
        const d1 = getDistSq(c.tileIdx, capital.tileIdx);
        const d2 = getDistSq(c.tileIdx, bestCity.tileIdx);
        
        if (d2 < d1) rebelCities.push(c);
        else loyalCities.push(c);
    });
    rebelCities.push(bestCity);
    
    // Transfer cities
    rebelCities.forEach(c => {
        c.nationId = rebel.id;
        rebel.cities.push(c);
    });
    n.cities = loyalCities;
    
    // Transfer tiles (Voronoi split)
    const capX = capital.tileIdx % width;
    const capY = Math.floor(capital.tileIdx / width);
    const rebX = bestCity.tileIdx % width;
    const rebY = Math.floor(bestCity.tileIdx / width);
    
    const newNTiles = [];
    n.tiles.forEach(tIdx => {
        const tx = tIdx % width;
        const ty = Math.floor(tIdx / width);
        const d1 = (tx-capX)**2 + (ty-capY)**2;
        const d2 = (tx-rebX)**2 + (ty-rebY)**2;
        
        if (d2 < d1) {
            ownerGrid[tIdx] = rebel.id;
            rebel.tiles.push(tIdx);
        } else {
            newNTiles.push(tIdx);
        }
    });
    n.tiles = newNTiles;
    
    // Distribute Stats
    const ratio = rebel.tiles.length / (rebel.tiles.length + n.tiles.length);
    
    rebel.pop = Math.floor(n.pop * ratio);
    n.pop = Math.floor(n.pop - rebel.pop);
    
    rebel.soldiers = Math.floor(n.soldiers * ratio);
    n.soldiers = Math.floor(n.soldiers - rebel.soldiers);
    
    rebel.gdp = Math.floor(n.gdp * ratio);
    n.gdp = Math.floor(n.gdp - rebel.gdp);
    
    // Push to nations array
    if (rebel.tiles.length > 0) {
        nations.push(rebel);
        rebel.updateCentroid();
        n.updateCentroid();
        
        // War
        declareWar(n, rebel, true);
        
        // Log
        const warTitle = n.isSocialist() ? "権力闘争" : "帝位継承戦争";
        const warDesc = n.isSocialist() ? `${n.name}の指導者交代に伴う権力闘争により、国が二つに割れました！` : `${n.name}の皇帝崩御に伴い、国が二つに割れました！双方が正統性を主張しています。`;
        
        log(`${warTitle}: ${warDesc}`, "log-war");
        n.addHistory(`内戦勃発: ${warTitle}`);
        rebel.addHistory(`内戦勃発: ${warTitle}`);
        
        // Reduce stability significantly
        n.stability = 30;
        rebel.stability = 30;
    }
}

function getDistSq(idx1, idx2) {
    const x1 = idx1 % width;
    const y1 = Math.floor(idx1 / width);
    const x2 = idx2 % width;
    const y2 = Math.floor(idx2 / width);
    return (x1-x2)**2 + (y1-y2)**2;
}

function triggerImperialCollapse(n) {
    if (activeScenario === 'TOTALLER_KRIEG') return;
    if (n.tiles.length < 5) return; 

    const collapseMsg = n.isSocialist() 
        ? `崩壊: 指導者交代をきっかけに${n.name}の体制が瓦解し、各地で権力が分立しました！`
        : `崩壊: 指導者の死をきっかけに、大帝国${n.name}は制御を失い、群雄割拠の時代へと突入しました！`;

    log(collapseMsg, "log-war");
    n.addHistory(`滅亡: 指導者交代に伴う国家崩壊`);

    // Determine split centers
    let centers = [];
    
    // Use existing cities as priority centers
    n.cities.forEach(c => {
        centers.push({ type: 'city', obj: c, tile: c.tileIdx });
    });

    // If too few cities, add random tiles
    const targetSplits = Math.max(4, Math.ceil(n.tiles.length / 30)); 
    
    let attempts = 0;
    while (centers.length < targetSplits && attempts < 100) {
        const t = n.tiles[Math.floor(Math.random() * n.tiles.length)];
        let tooClose = false;
        const cx = t % width; 
        const cy = Math.floor(t / width);
        
        for (let c of centers) {
            const ox = c.tile % width;
            const oy = Math.floor(c.tile / width);
            if ((cx-ox)**2 + (cy-oy)**2 < 50) { 
                tooClose = true;
                break;
            }
        }
        
        if (!tooClose) {
            centers.push({ type: 'tile', obj: null, tile: t });
        }
        attempts++;
    }

    // Create new nations for each center
    const warlords = [];
    centers.forEach((center, idx) => {
        const w = new Nation();
        inheritIsolationism(n, w);
        inheritNameCulture(w, n);
        w.tech = n.tech;
        w.religion = n.religion;
        w.ecoIdeology = n.ecoIdeology;
        
        const sys = generatePoliticalSystem(n.tech);
        w.sysBroad = sys.sysBroad;
        w.sysDetailed = sys.sysDetailed;
        w.govType = w.sysDetailed;
        w.sovereign = sys.sovereign;
        if (w.sysBroad === '民主主義') w.generateParties();
        
        // Name generation
        if (center.type === 'city') {
            const city = center.obj;
            // Remove suffixes like 市, 府, etc
            const prefix = city.name.replace(/[市府京都港要塞]+$/, "");
            // 固有名詞固定化中は、分裂元の国名を継承する。
            // それ以外は中心都市の名を冠し、重なれば親国名からの派生名にする。
            w.baseName = isFixedProperNamesEnabled ? n.baseName
                : (isLivingBaseNameTaken(prefix, w.id)
                    ? (variantBaseName(n.baseName, center.tile, n.centroid?.x, n.centroid?.y, w.cultureType, w.id) || prefix)
                    : prefix);
        } else {
             // 都市が無い中心では、親国名の派生名（東◯◯等）か立地由来の名前になる。
             w.baseName = isFixedProperNamesEnabled ? n.baseName : generateLocationBaseName(w, center.tile, n);
        }
        w.updateName();

        w.color = `hsl(${Math.random()*360}, 70%, 50%)`;
        w.relations = {};
        
        // Assign center city if exists
        if (center.type === 'city') {
            const city = center.obj;
            city.nationId = w.id;
            w.cities.push(city);
        } else {
             const cityName = w.generateCityName();
             const city = new City(cityName, center.tile, w.id);
             w.cities.push(city);
        }
        
        warlords.push(w);
        nations.push(w);
        rememberRegionName(w, center.tile);
    });
    
    // Clear parent cities list as they are reassigned
    n.cities = [];

    // Voronoi Assignment
    const oldTiles = [...n.tiles];
    n.tiles = [];
    
    oldTiles.forEach(tIdx => {
        const tx = tIdx % width;
        const ty = Math.floor(tIdx / width);
        
        let bestWarlord = null;
        let minDist = Infinity;
        
        warlords.forEach((w, wIdx) => {
            const centerTile = centers[wIdx].tile;
            const cx = centerTile % width;
            const cy = Math.floor(centerTile / width);
            const dist = (tx-cx)**2 + (ty-cy)**2;
            
            if (dist < minDist) {
                minDist = dist;
                bestWarlord = w;
            }
        });
        
        if (bestWarlord) {
            ownerGrid[tIdx] = bestWarlord.id;
            bestWarlord.tiles.push(tIdx);
        }
    });

    // Distribute Stats & Finalize
    const totalNewTiles = warlords.reduce((sum, w) => sum + w.tiles.length, 0);
    
    warlords.forEach(w => {
        if (w.tiles.length === 0) {
            w.isDead = true;
            return;
        }
        
        const ratio = w.tiles.length / totalNewTiles;
        
        w.pop = Math.floor(n.pop * ratio);
        w.gdp = Math.floor(n.gdp * ratio);
        w.soldiers = Math.floor(n.soldiers * ratio); 
        w.tanks = Math.floor(n.tanks * ratio);
        w.ships = Math.floor(n.ships * ratio);
        
        w.updateCentroid();
        
        warlords.forEach(other => {
            if (w !== other) {
                w.relations[other.id] = -100;
                w.atWarWith.push(other.id);
                if (!other.atWarWith.includes(w.id)) other.atWarWith.push(w.id);
            }
        });
        
        w.stability = 40 + Math.random() * 20; 
        w.addHistory(`建国: ${n.name}の崩壊により成立`);
    });

    rememberRegionName(n);
    n.isDead = true;
    n.pop = 0;
    n.soldiers = 0;
}

function simulateDomesticPolitics(n) {
    // 0. Approval Rating & Legislation Logic (New System)
    if (!n.lastGdp) n.lastGdp = n.gdp;
    
    // Approval Drift
    let targetApproval = 50;
    if (n.gdp > n.lastGdp) targetApproval += 10;
    if (n.stability > 80) targetApproval += 10;
    if (n.stability < 40) targetApproval -= 20;
    if (n.unrest > 20) targetApproval -= n.unrest / 2;
    
    n.president.approval += (targetApproval - n.president.approval) * 0.05;
    n.president.approval = clamp(n.president.approval, 0, 100);
    n.lastGdp = n.gdp;

    // Check Divided Government
    const rulingParty = n.parties.find(p => p.name === n.president.party);
    const isDivided = rulingParty ? (rulingParty.seats < n.parliamentSize / 2) : false;
    n.isDividedGovernment = isDivided;

    // Legislation Attempt (Quarterly: once every ~3 ticks assuming sim speed)
    // Actually run every tick with low probability
    let legChance = 0.05; 
    if (isDivided) legChance = 0.01; // Gridlock
    else legChance = 0.10; // Unified

    if (Math.random() < legChance && rulingParty) {
        // Successful Legislation
        const stats = rulingParty.stats;
        let passed = true;
        
        // Apply Effects
        if (stats) {
            n.stability = clamp(n.stability + stats.stab, 0, 100);
            n.gdp = Math.floor(n.gdp * (1 + stats.gdp * 0.005)); // Small compound growth
            n.industry += stats.gdp * 2;
            
            // Military / Tech
            if (stats.mil > 0) {
                n.soldiers += 500;
                n.tanks += 1;
            } else if (stats.mil < 0) {
                 n.soldiers = Math.max(0, n.soldiers - 500);
            }
            
            if (stats.tech > 0 && Math.random() < stats.tech) {
                 // Research boost
                 n.industry += 1;
            }
        }
        
        n.president.approval = clamp(n.president.approval + 1, 0, 100);
        // Log occasionally
        if (Math.random() < 0.1) {
            log(`政策通過: ${rulingParty.name}主導の法案が可決されました。(支持率: ${n.president.approval.toFixed(1)}%)`, "log-peace");
        }
    } else if (isDivided && Math.random() < 0.02) {
        // Gridlock Event
        n.president.approval = clamp(n.president.approval - 2, 0, 100);
        n.stability = clamp(n.stability - 1, 0, 100);
        log(`政治的膠着: ねじれ国会により法案が廃案となりました。(支持率: ${n.president.approval.toFixed(1)}%)`, "log-war");
    }

    // 1. Local & National Support Fluctuation
    
    // a. Update City Level Support
    n.cities.forEach(city => {
        let total = 0;
        n.parties.forEach(p => {
            let current = city.partySupport[p.name] || 0;
            // Random drift
            let change = (Math.random() - 0.5) * 4; 
            // Regional events or trends could go here
            city.partySupport[p.name] = Math.max(0, current + change);
            total += city.partySupport[p.name];
        });
        // Normalize city support
        n.parties.forEach(p => {
            city.partySupport[p.name] = (city.partySupport[p.name] / total) * 100;
        });
    });

    // b. Calculate National Average (Population Weighted - Simplified to City Average for now)
    // To be precise we should weight by city size, but uniform is ok for this level of sim.
    let nationalSums = {};
    n.parties.forEach(p => nationalSums[p.name] = 0);
    
    n.cities.forEach(city => {
        n.parties.forEach(p => {
            nationalSums[p.name] += city.partySupport[p.name];
        });
    });
    
    n.parties.forEach(p => {
        if (n.cities.length > 0) {
            p.support = nationalSums[p.name] / n.cities.length;
        }
    });

    // c. Record History
    if (year % 1 === 0) { // Record every year
        let historyEntry = { year: year, parties: [] };
        n.parties.forEach(p => {
            historyEntry.parties.push({ name: p.name, color: p.color, support: p.support });
        });
        // Keep last 100 years
        pushCappedHistory(n.supportHistory, historyEntry, SUPPORT_HISTORY_LIMIT);
    }

    // 2. Random Events (Enhanced)
    if (Math.random() < 0.03) {
        const events = [
            { msg: "経済ブーム！大統領の支持率が上昇。", target: "approval", effect: 5, type: "good" },
            { msg: "不景気の波。大統領の支持率が低下。", target: "approval", effect: -5, type: "bad" },
            { msg: "政治スキャンダル発覚。政権への信頼が揺らいでいます。", target: "approval", effect: -8, type: "bad" },
            { msg: "大規模な抗議デモが発生。国内が不安定化しています。", target: "stability", effect: -10, type: "bad" },
            { msg: "新技術の導入により国力が増大。", target: "gdp", effect: n.gdp * 0.05, type: "good" }
        ];

        // Specific Hardcore Events
        if (Math.random() < 0.1) {
            events.push({ msg: "最高裁判事の空席が発生。後任指名を巡り対立が激化。", target: "stability", effect: -15, type: "bad" });
        }
        if (n.isDividedGovernment && Math.random() < 0.2) {
            events.push({ msg: "予算不成立の危機！政府閉鎖の懸念が高まっています。", target: "approval_gdp", effect: -10, type: "bad" });
        }
        if (n.stability < 50 && Math.random() < 0.1) {
            events.push({ msg: "州レベルでの離脱運動が観測されています。", target: "stability", effect: -5, type: "bad" });
        }

        const evt = events[Math.floor(Math.random() * events.length)];
        
        // Identify ruling party
        let rulingParty = n.parties.find(p => p.name === n.president.party);
        if (!rulingParty) rulingParty = n.parties[0];

        if (evt.target === "approval") {
            n.president.approval += evt.effect;
            log(`国内ニュース: ${evt.msg} (支持率: ${n.president.approval.toFixed(1)}%)`, evt.type === "good" ? "log-peace" : "log-war");
        } else if (evt.target === "stability") {
            n.stability = clamp(n.stability + evt.effect, 0, 100);
            log(`国内ニュース: ${evt.msg}`, "log-war");
        } else if (evt.target === "gdp") {
            n.gdp += evt.effect;
            n.president.approval += 2;
            log(`国内ニュース: ${evt.msg}`, "log-peace");
        } else if (evt.target === "approval_gdp") {
            n.president.approval += evt.effect;
            n.gdp = Math.floor(n.gdp * 0.98); // 2% loss
            log(`政治危機: ${evt.msg}`, "log-war");
        }
        
        // Clamp Approval
        n.president.approval = clamp(n.president.approval, 0, 100);
        
        // Slight Party Support Shift based on event sentiment
        if (evt.type === "good") rulingParty.support += 1;
        else rulingParty.support -= 1;
    }

    // 3. Elections
    
    // Midterm Elections
    if (year === n.midtermYear) {
        log(`中間選挙: 国民の信を問う時が来ました。(大統領支持率: ${n.president.approval.toFixed(1)}%)`, "log-info");
        n.midtermYear = year + 4;
        
        // Swing Calculation based on Approval
        // e.g. Approval 40% -> -5% support swing against ruling party
        let swing = (n.president.approval - 50) * 0.5; 
        
        // Apply swing to seat calculation (Temporary for seat allocation)
        let totalSeats = n.parliamentSize;
        let tempSupport = {};
        let totalTempSupport = 0;
        
        n.parties.forEach(p => {
            let s = p.support;
            if (p.name === n.president.party) s += swing;
            else s -= (swing / (n.parties.length - 1));
            
            s = Math.max(0, s);
            tempSupport[p.name] = s;
            totalTempSupport += s;
        });
        
        // Assign Seats
        let remaining = totalSeats;
        n.parties.forEach(p => {
            let ratio = tempSupport[p.name] / totalTempSupport;
            let seats = Math.floor(ratio * totalSeats);
            p.seats = seats;
            remaining -= seats;
        });
        
        // Give remainder to party with highest temp support
        let winner = n.parties.reduce((prev, curr) => tempSupport[prev.name] > tempSupport[curr.name] ? prev : curr);
        winner.seats += remaining;
        
        let resultMsg = swing > 0 ? "与党が議席を維持・拡大しました。" : "与党が議席を減らしました。";
        log(`中間選挙結果: ${resultMsg}`, "log-peace");
    }

    // Presidential Elections
    if (year >= n.electionYear) {
        log(`大統領選挙: 選挙の年がやってきました！`, "log-info");
        n.electionYear = year + 4;
        
        // 1. Concurrent Congressional Election (Base support, separate from Midterm swing)
        // Reset seats based on current actual support (which drifts over time)
        let remainingSeats = n.parliamentSize;
        n.parties.forEach(p => {
            let seats = Math.floor((p.support / 100) * n.parliamentSize);
            p.seats = seats;
            remainingSeats -= seats;
        });
        let seatWinner = n.parties.reduce((prev, current) => (prev.support > current.support) ? prev : current);
        seatWinner.seats += remainingSeats;

        // 2. Electoral College (Presidential)
        let evResults = {};
        let totalEV = 0;
        n.parties.forEach(p => evResults[p.name] = 0);
        
        n.cities.forEach(city => {
            let cityWinner = null;
            let maxSupport = -1;
            // Find local winner
            n.parties.forEach(p => {
                let support = city.partySupport[p.name] || 0;
                if (support > maxSupport) {
                    maxSupport = support;
                    cityWinner = p;
                }
            });
            
            if (cityWinner) {
                let ev = city.electoralVotes || 3;
                evResults[cityWinner.name] += ev;
                totalEV += ev;
            }
        });
        
        // Find Winner
        let presWinnerName = Object.keys(evResults).reduce((a, b) => evResults[a] > evResults[b] ? a : b);
        let presWinnerParty = n.parties.find(p => p.name === presWinnerName);
        let winnerEV = evResults[presWinnerName];
        
        // Term Logic
        let newPresName = "";
        let isReelection = false;
        
        if (n.president.party === presWinnerName && n.president.term < 2) {
            // Re-elected
            newPresName = n.president.name;
            n.president.term++;
            isReelection = true;
        } else {
            // New President (Term limit or Party change)
            newPresName = n.generateLeaderName();
            n.president.term = 1;
        }
        
        // Update President
        n.president.name = newPresName;
        n.president.party = presWinnerName;
        n.president.ideology = presWinnerParty.ideology;
        n.president.approval = 55; // Reset approval (Honeymoon)
        n.leader = newPresName;

        log(`大統領選結果: ${presWinnerName}が勝利しました (獲得選挙人: ${winnerEV}/${totalEV})。${newPresName}が大統領に就任。`, "log-peace");
        n.addHistory(`選挙: ${presWinnerName}勝利 (${winnerEV}EV), ${newPresName}就任`);
    }
}

function simulateTick() {
    // 世界統計の年次記録（観測のみ。その年の処理・乱数消費の前に測る）。
    recordWorldStatsYear();
    // 各国の政策ツリーを年次シミュレーションに接続する。
    simulatePolicyTrees();

    if (worldTension >= 70) {
        hasExperiencedHighWorldTension = true;
    }

    // 民主主義の目覚めイベントのチェック
    if (!isDemocracyAwakened) {
        let maxTech = 0;
        nations.forEach(n => { if (!n.isDead && n.tech > maxTech) maxTech = n.tech; });
        if (maxTech >= 2 || year >= 1700) {
            isDemocracyAwakened = true;
            log("歴史的転換点: 「民主主義の目覚め」！ 民衆が自らの権利を主張し始め、共和制や立憲君主制の思想が広まりました。", "log-peace");
            showEventModal({
                title: "民主主義の目覚め",
                category: "思想の誕生",
                icon: "🏛️",
                description: "民衆が自らの権利と自由を主張し始めました。絶対的な支配から解き放たれ、国民が主権を握る共和制や立憲君主制の思想が世界各地へ広まりつつあります。",
                details: `発生年: 第${year}年 | 解放: 民主主義政治体制・立憲君主制`,
                themeColor: "#00f0ff",
                themeGlow: "rgba(0, 240, 255, 0.4)",
                themeBg: "rgba(0, 240, 255, 0.12)"
            });
        }
    }

    // 社会主義の芽生えイベントのチェック
    if (!isSocialismSprouted) {
        let maxTech = 0;
        nations.forEach(n => { if (!n.isDead && n.tech > maxTech) maxTech = n.tech; });
        if (maxTech >= 2 || year >= 1848) {
            isSocialismSprouted = true;
            log("歴史的転換点: 「社会主義の芽生え」！ 工業化の進展と共に労働者が団結し、社会主義・共産主義の思想が広まり始めました。", "log-peace");
            showEventModal({
                title: "社会主義の芽生え",
                category: "思想の誕生",
                icon: "🚩",
                description: "工業化の進展と共に労働者が団結を強化。生産手段の社会化と平等を掲げる社会主義・共産主義の思想が大きな波となって世界を揺るがし始めています。",
                details: `発生年: 第${year}年 | 解放: 前衛党独裁・計画経済体制`,
                themeColor: "#ff3b30",
                themeGlow: "rgba(255, 59, 48, 0.4)",
                themeBg: "rgba(255, 59, 48, 0.15)"
            });
        }
    }

    // 生存国家と考え方の統計
    const livingNations = nations.filter(n => !n.isDead);
    const demoCount = livingNations.filter(n => n.sysBroad === '民主主義').length;
    const socCount = livingNations.filter(n => n.isSocialist()).length;

    if (demoCount > 0) hasHadDemocracy = true;
    if (socCount > 0) hasHadSocialism = true;

    // 民主主義の敗北イベントのチェック
    if (isDemocracyAwakened && hasHadDemocracy && !isDemocracyDefeated && demoCount === 0 && livingNations.length > 0) {
        isDemocracyDefeated = true;
        log("歴史的転換点: 「民主主義の敗北」！ 世界からすべての民主主義国家が消滅しました。権威主義・全体主義の暗雲が世界を覆います。", "log-war");
        showEventModal({
            title: "民主主義の敗北",
            category: "思想の黄昏",
            icon: "🖤",
            description: "最後の民主国家が倒れ、世界から民主主義が完全に消滅しました。民衆の自由と権利の灯火は消え去り、世界は再び強権的な支配の時代へと突入します。",
            details: `発生年: 第${year}年 | 効果: 民主主義国家の新規出現率が大幅低下`,
            themeColor: "#6b7280",
            themeGlow: "rgba(107, 114, 128, 0.5)",
            themeBg: "rgba(107, 114, 128, 0.15)"
        });
    } else if (isDemocracyDefeated && livingNations.length > 0 && (demoCount / livingNations.length) >= (2 / 3)) {
        // 民主主義の復権イベントのチェック (全体の3分の2以上)
        isDemocracyDefeated = false;
        log("歴史的転換点: 「民主主義の復権」！ 暗黒の時代を乗り越え、世界の3分の2以上が再び民主政治を選択しました。", "log-peace");
        showEventModal({
            title: "民主主義の復権",
            category: "思想の復活",
            icon: "🕊️",
            description: "長い抑圧と暗黒の時代を経て、民主主義が再び力強く甦りました。世界の過半数と3分の2を覆う民主主義国家群が、自由と自由平等の新時代を告げています。",
            details: `発生年: 第${year}年 | 民主国家割合: ${(demoCount / livingNations.length * 100).toFixed(1)}%`,
            themeColor: "#38bdf8",
            themeGlow: "rgba(56, 189, 248, 0.5)",
            themeBg: "rgba(56, 189, 248, 0.15)"
        });
    }

    // 社会主義の敗北イベントのチェック
    if (isSocialismSprouted && hasHadSocialism && !isSocialismDefeated && socCount === 0 && livingNations.length > 0) {
        isSocialismDefeated = true;
        log("歴史的転換点: 「社会主義の敗北」！ 世界からすべての社会主義国家が消滅しました。資本主義と伝統的秩序が勝利を収めました。", "log-war");
        showEventModal({
            title: "社会主義の敗北",
            category: "思想の黄昏",
            icon: "🥀",
            description: "最後の社会主義・共産主義国家が消滅しました。労働者の理想を掲げた実験は終わりを迎え、資本主義と伝統的秩序が完全な勝利を収めました。",
            details: `発生年: 第${year}年 | 効果: 社会主義体制の新規出現率が大幅低下`,
            themeColor: "#9a3412",
            themeGlow: "rgba(154, 52, 18, 0.5)",
            themeBg: "rgba(154, 52, 18, 0.15)"
        });
    } else if (isSocialismDefeated && livingNations.length > 0 && (socCount / livingNations.length) >= (2 / 3)) {
        // 社会主義の復権イベントのチェック (全体の3分の2以上)
        isSocialismDefeated = false;
        log("歴史的転換点: 「社会主義の復権」！ 世界の3分の2以上を社会主義国家が占め、新たな革命の時代が到来しました。", "log-peace");
        showEventModal({
            title: "社会主義の復権",
            category: "思想の復活",
            icon: "🚩",
            description: "一度は消えかけた赤き理想の灯火が、世界中で圧倒的なうねりとなって再燃しました。世界の3分の2以上が社会主義・共産主義のもとに結束しています。",
            details: `発生年: 第${year}年 | 社会主義国家割合: ${(socCount / livingNations.length * 100).toFixed(1)}%`,
            themeColor: "#ef4444",
            themeGlow: "rgba(239, 68, 68, 0.5)",
            themeBg: "rgba(239, 68, 68, 0.15)"
        });
    }

    // 世界統一の達成イベントのチェック
    // 独立国が1国だけで、残り全部がその国の傀儡国なら、実質的な世界統一とみなす
    const independentNations = livingNations.filter(n => !n.isPuppet);
    const puppetNations = livingNations.filter(n => n.isPuppet);
    if (!isWorldUnified && independentNations.length === 1
        && puppetNations.every(n => n.masterId === independentNations[0].id)) {
        isWorldUnified = true;
        const unifiedNation = independentNations[0];
        unifiedNation.addHistory("世界統一を達成");
        log(`歴史的偉業: 「${unifiedNation.name}」によって世界統一が達成されました！`, "log-peace");
        showEventModal({
            title: "世界統一の達成",
            category: "歴史的偉業",
            icon: "👑",
            description: puppetNations.length > 0
                ? `「${unifiedNation.name}」が、傀儡国${puppetNations.length}国を従えて世界に存在するすべての国家をその統治下に収めました。長きにわたる戦乱と紛争の歴史は終わりを告げ、地球上に唯一無二の大帝国・統一秩序が誕生しました。`
                : `「${unifiedNation.name}」が世界に存在するすべての国家を統合し、全陸地を統治下に収めました。長きにわたる戦乱と紛争の歴史は終わりを告げ、地球上に唯一無二の大帝国・統一秩序が誕生しました。`,
            details: puppetNations.length > 0
                ? `達成年: 第${year}年 | 統一国家: ${unifiedNation.name} | 傀儡国: ${puppetNations.length}国`
                : `達成年: 第${year}年 | 統一国家: ${unifiedNation.name}`,
            themeColor: "#f1c40f",
            themeGlow: "rgba(241, 196, 15, 0.5)",
            themeBg: "rgba(241, 196, 15, 0.15)"
        });
    }

    updateMilitaryGrid();
    if (mapDirty) {
        updateContinents();
        mapDirty = false;
    }

    // 徹底抗戦モードのゲームオーバー判定
    if (activeScenario === 'TOTALLER_KRIEG') {
        const axis = nations.find(n => n.name === '枢軸国');
        const allies = nations.find(n => n.name === '連合国');
        
        if (axis && (axis.isDead || axis.isPuppet)) {
            isPaused = true;
            alert(`徹底抗戦終了: 枢軸国は降伏しました。\n生存期間: ${year}年`);
            return;
        } else if (allies && (allies.isDead || allies.isPuppet)) {
            isPaused = true;
            alert(`徹底抗戦終了: 連合国は降伏しました。\n枢軸国の勝利です！ (生存期間: ${year}年)`);
            return;
        }
    }

    let totalPop = 0;
    const totalLandTiles = getLandTileCount();

    // 緊張感の自然減衰
    worldTension = Math.max(0, worldTension - 0.2);

    // === 大国協調体制（ウィーン体制）の処理 ===
    if (concertDuration > 0) {
        concertDuration--;
        
        // 崩壊条件のチェック
        let shouldCollapse = false;
        let collapseReason = "";
        
        for (let mId of concertMembers) {
            const m = nations.find(n => n.id === mId);
            if (!m || m.isDead || m.isPuppet) {
                shouldCollapse = true;
                collapseReason = "メンバー国の滅亡または傀儡化";
                break;
            }
            if (m.stability < 30) {
                shouldCollapse = true;
                collapseReason = `メンバー国（${m.name}）の深刻な国内不安`;
                break;
            }
        }
        
        if (shouldCollapse) {
            log(`【大国協調崩壊】${collapseReason}により、大国協調体制は崩壊しました。世界は再び戦乱の混沌に包まれます。`, "log-war");
            concertDuration = 0;
            concertMembers = [];
        } else {
            // 協調効果: 緊張感の更なる減衰
            worldTension = Math.max(0, worldTension - 1.0);
            
            // 35%の確率で他国間の戦争を強制仲介
            if (Math.random() < 0.35) {
                // 協調メンバー以外の交戦中ペアを探す
                let warPairs = [];
                nations.forEach(n => {
                    if (!n.isDead && !concertMembers.includes(n.id) && n.atWarWith.length > 0) {
                        n.atWarWith.forEach(eId => {
                            if (!concertMembers.includes(eId) && eId > n.id) { // eId > n.id to avoid duplicate pairs
                                const enemy = nations.find(e => e.id === eId);
                                if (enemy && !enemy.isDead) {
                                    warPairs.push({ a: n, b: enemy });
                                }
                            }
                        });
                    }
                });
                
                if (warPairs.length > 0) {
                    const pair = warPairs[Math.floor(Math.random() * warPairs.length)];
                    concludePeace(pair.a, pair.b, 'WHITE_PEACE');
                    log(`【協調介入】大国協調体制による合同外交介入により、${pair.a.name}と${pair.b.name}の戦争は強制的に終結させられました。`, "log-peace");
                }
            }
            
            if (concertDuration === 0) {
                log("【大国協調終結】合意期限が満了したため、大国協調体制は円満に終了しました。平和な一時が終わり、再び動乱の時代へ向かいます。", "log-info");
                concertMembers = [];
            }
        }
    } else {
        // トリガーチェック
        // 1. 緊張度が40%以上
        // 2. 世界覇権国（秩序維持国）が存在しない
        // 3. 2カ国以上の大国が存在する
        if (worldTension > 40 && hegemonStatus !== "秩序維持国" && activeScenario !== 'TOTALLER_KRIEG') {
            const gps = getGreatPowers();
            if (gps.length >= 2) {
                concertDuration = Math.floor(25 + Math.random() * 25); // 25 to 50 ticks
                concertMembers = gps.map(g => g.id);
                
                // メンバー国同士が戦争中であれば即座に強制和解
                for (let i = 0; i < gps.length; i++) {
                    for (let j = i + 1; j < gps.length; j++) {
                        const gp1 = gps[i];
                        const gp2 = gps[j];
                        if (gp1.atWarWith.includes(gp2.id)) {
                            concludePeace(gp1, gp2, 'WHITE_PEACE');
                        }
                    }
                }
                
                worldTension = Math.max(0, worldTension - 20); // 緊張度の緩和
                log(`【大国協調発足】急激な国際緊張に対抗し、主要大国（${gps.map(g => g.name).join('、')}）は世界の秩序と安定を回復するため「大国協調体制」を組織しました。`, "log-peace");
            }
        }
    }

    // 長期高緊張による厭戦
    if (worldTension > 90) {
        highTensionDuration++;
    } else {
        highTensionDuration = 0;
    }

    let tensionThreshold = (activeScenario === 'QUIET_SPARKS') ? 10 : 1000;
    if (highTensionDuration > tensionThreshold && activeScenario !== 'TOTALLER_KRIEG') {
        // 全世界的な和平交渉 (必ずしも平和にはならない)
        let eventName = (activeScenario === 'QUIET_SPARKS') ? "10年戦争の弊害" : "千年戦争の疲弊";
        log(`${eventName}: 世界中で厭戦気分が高まり、各国で和平交渉が開始されました。`, "log-peace");
        
        // 交渉済みペアを記録 (A-BとB-Aで二重処理しないため)
        const negotiatedPairs = new Set();

        nations.forEach(n => {
            if (!n.isDead && n.atWarWith.length > 0) {
                const enemies = [...n.atWarWith];
                enemies.forEach(eId => {
                    const pairKey = [n.id, eId].sort().join('-');
                    if (negotiatedPairs.has(pairKey)) return;
                    negotiatedPairs.add(pairKey);

                    const enemy = nations.find(e => e.id === eId);
                    if (enemy && !enemy.isDead) {
                        const { ratio, stronger: strong, weaker: weak } = getPeacePowerRatio(n, enemy);

                        if (ratio > 1.5) {
                            // 一方が有利な場合。優勢が大きいほど要求を強め、
                            // 圧倒的な差では白紙講和を候補にしない。
                            const rand = Math.random();
                            if (ratio >= 5) {
                                concludePeace(strong, weak,
                                    weak.stability < 45 || weak.cities.length <= 2 ? 'PUPPET' : 'ANNEX_BORDER');
                            } else if (ratio >= 3) {
                                concludePeace(strong, weak, rand < 0.65 ? 'ANNEX_BORDER' : 'PARTIAL_PEACE');
                            } else if (rand < 0.7) {
                                concludePeace(strong, weak, 'PARTIAL_PEACE');
                            } else {
                                concludePeace(strong, weak, 'ANNEX_BORDER');
                            }
                        } else {
                            // 膠着状態
                            const rand = Math.random();
                            if (rand < 0.8) {
                                // 疲弊して停戦
                                concludePeace(n, enemy, 'WHITE_PEACE');
                            } else {
                                // 意地の張り合い
                                log(`交渉決裂: ${n.name}と${enemy.name}は互いに譲歩せず、泥沼の戦いが続きます。`, "log-war");
                            }
                        }
                    }
                });
            }
        });
        highTensionDuration = 0;
        worldTension = Math.max(0, worldTension - 30); // 緊張緩和するが完全平和ではない
    }

    // Update alliance centroids for rendering
    alliances.forEach(a => a.updateCentroid());

    // 1. 内政フェーズ
    // 世界最高技術は国家ごとに数え直さず、年次処理を通して追跡する
    // （処理中に技術が上がった国も従来通り即座に反映される）。
    let worldMaxTech = 0;
    nations.forEach(n => { if (!n.isDead && (n.tech || 0) > worldMaxTech) worldMaxTech = n.tech; });
    nations.forEach(n => {
        if (n.isDead) return;
        
        handlePolitics(n);

        // 未開拓地の植民 (技術力・国力に応じて開拓スピードが向上)
        const gdpBonus = Math.min(0.08, (n.gdp / 5000) * 0.02);
        const industryBonus = Math.min(0.05, (n.industry / 200) * 0.01);
        const isolationColonizationFactor = isIsolationistNation(n) ? 0.22 : 1;
        const colonizationChance = (0.01 + (n.tech * 0.02) + gdpBonus + industryBonus) * isolationColonizationFactor; // 孤立主義国も低頻度で開拓
        if (n.tech >= 1 && Math.random() < colonizationChance) {
            // 国力・技術力が高い国は1ターンに最大複数マス開拓可能
            const normalMaxTiles = Math.min(3, 1 + Math.floor(n.tech / 2) + (n.gdp > 1000 ? 1 : 0));
            const maxTilesPerTurn = isIsolationistNation(n) ? 1 : normalMaxTiles;
            let tilesColonized = 0;

            for (let step = 0; step < maxTilesPerTurn; step++) {
                const sampleTiles = [];
                for(let i=0; i<10; i++) {
                    if (n.tiles.length > 0) {
                        sampleTiles.push(n.tiles[Math.floor(Math.random() * n.tiles.length)]);
                    }
                }
                
                let stepDone = false;
                for(const tIdx of sampleTiles) {
                    const cx = tIdx % width;
                    const cy = Math.floor(tIdx / width);
                    
                    const neighbors = [[0,1],[0,-1],[1,0],[-1,0]];
                    // ランダムな順序で試す
                    neighbors.sort(() => Math.random() - 0.5);

                    for(const [dx, dy] of neighbors) {
                        let nx=cx+dx, ny=cy+dy;
                        if(nx>=0 && nx<width && ny>=0 && ny<height) {
                            let nIdx = ny*width+nx;
                            if(ownerGrid[nIdx] === -1 && (grid[nIdx] === 1 || grid[nIdx] === 2)) { // 未所属の陸地または山岳
                                ownerGrid[nIdx] = n.id;
                                n.tiles.push(nIdx);
                                n.gdp = Math.max(0, n.gdp - 5);
                                stepDone = true;
                                tilesColonized++;
                                break;
                            }
                        }
                    }

                    // 陸上での拡大ができなかった場合、海を越えた未開拓地への植民（海軍力がある程度必要）
                    if (!stepDone && n.ships >= 5) {
                        const maxDist = Math.min(10, 3 + Math.floor(n.ships / 3));
                        const seaIdx = findUnclaimedLandAcrossSea(tIdx, maxDist);
                        if (seaIdx !== -1) {
                            ownerGrid[seaIdx] = n.id;
                            n.tiles.push(seaIdx);
                            n.gdp = Math.max(0, n.gdp - 10); // 海を越えるための追加コスト
                            log(`入植: ${n.name}は海軍力（船数: ${n.ships}）を活かして、海を越えた未開拓地に入植しました。`, "log-info");
                            stepDone = true;
                            tilesColonized++;
                        }
                    }

                    if(stepDone) break;
                }
                if (!stepDone) break;
            }
            if (tilesColonized > 0) {
                n.updateCentroid();
            }
        }

        // 都市の建設
        // 孤立主義国は海外拡張の代わりに、国内へ都市を次々に整備する。
        const cityThreshold = isIsolationistNation(n) ? 10 : 50;
        const cityChance = isIsolationistNation(n) ? 0.25 : 0.05;
        if (n.tiles.length > (n.cities.length + 1) * cityThreshold && Math.random() < cityChance) {
            const potentialTiles = n.tiles.filter(t => !n.cities.some(c => c.tileIdx === t));
            if (potentialTiles.length > 0) {
                const newTile = potentialTiles[Math.floor(Math.random() * potentialTiles.length)];
                const cityName = n.generateCityName();
                n.cities.push(new City(cityName, newTile, n.id));
                rememberRegionName(n, newTile);
                if (isIsolationistNation(n)) n.stability = Math.min(100, n.stability + 1);
                log(`${n.name}が新たな都市「${cityName}」を建設しました。`, "log-info");
            }
        }

        // 人口増加: 領土面積と技術に基づくロジスティック回帰モデル
        let capacity = n.tiles.length * 1000 * (1 + n.tech * 0.5) * (isIsolationistNation(n) ? 1.6 : 1);
        let growth = (isIsolationistNation(n) ? 0.03 : 0.02) * (1 - n.pop / capacity);
        if (growth < -0.01) growth = -0.01; // 急激な減少を抑える
        n.pop = Math.floor(n.pop * (1 + growth));
        
        // GDP成長: 工業力と人口、技術（人口依存度を下げる）。
        // 予算配分の産業比率が高いほど成長し、福祉比率は安定・支持を支える。
        const budget = budgetOf(n);
        const domesticBonus = isIsolationistNation(n) ? 1.75 : 1;
        n.gdp += ((n.industry * 2) + (n.pop * 0.002) * (1 + n.tech)) * domesticBonus
            * getRegimeProfile(n).economy * (leaderTraitOf(n)?.economyMul || 1)
            * (0.72 + budget.industry * 1.15);
        n.industry += budget.industry * 0.55 * (n.tech >= 2 ? 1.3 : 0.7);
        n.stability = clamp(n.stability + (budget.welfare - 0.22) * 1.1, 0, 100);
        n.regimeSupport = clamp((n.regimeSupport ?? 50) + (budget.welfare - 0.22) * 0.9, 0, 100);
        if (isIsolationistNation(n)) {
            n.industry += 0.25;
            n.stability = Math.min(100, n.stability + 0.12);
        }
        
        // 軍備増強: 予算配分の軍事比率で決まる。戦時は配分を上回って動員する。
        let milBudget = n.gdp * (0.04 + budget.military * 0.35);
        if (n.atWarWith.length > 0) milBudget = Math.max(milBudget, n.gdp * 0.3); // 戦時体制

        // 兵士雇用 / 維持。補充は人口・GDPに比例し、大国ほど速く立て直す。
        // 維持費が軍事予算を超える分は兵力が少しずつ目減りする。
        let desiredSoldiers = Math.floor(n.pop * (isIsolationistNation(n) ? 0.08 : 0.05)); // 人口の5%が上限目安
        const recruitRate = Math.max(10, Math.floor(n.pop * 0.004 + n.gdp * 0.01));
        if (n.soldiers < desiredSoldiers && milBudget > 0) {
            const recruited = Math.min(desiredSoldiers - n.soldiers, recruitRate);
            n.soldiers += recruited;
            milBudget -= recruited * 0.5;
        }
        const upkeep = n.soldiers * 0.002 + n.tanks * 2 + n.ships * 3;
        if (upkeep > Math.max(50, n.gdp * 0.35)) {
            // 維持できない装備・兵力は退役・廃棄される（無限蓄積の防止）。
            n.soldiers = Math.floor(n.soldiers * 0.99);
            if (n.tanks > 0 && Math.random() < 0.3) n.tanks--;
            if (n.ships > 0 && Math.random() < 0.3) n.ships--;
        }
        // industry には人口・技術に応じた上限があり、上限付近では伸びが鈍る。
        const industryCap = 40 + n.tech * 45 + Math.min(80, n.tiles.length * 0.35);
        if (n.industry > industryCap) {
            n.industry = Math.max(industryCap, n.industry * 0.995);
        }
        
        // 技術発展: 研究予算で研究ポイントを蓄積し、閾値で技術が上がる。
        // 先行国がいる技術は拡散でキャッチアップが速く、年代ゲートも緩む。
        if (n.tech < 4) {
            const maxTech = worldMaxTech;
            const lag = Math.max(0, maxTech - n.tech);
            let gain = budget.research * (4.4 + Math.min(6, n.gdp / 1250))
                * (0.7 + n.industry / 90);
            gain *= 1 + lag * 0.85; // 拡散によるキャッチアップ
            // 同盟国・隣接国に先行技術があればさらに速い。
            // lag=0（自国が世界最高）なら先行パートナーは存在しない。
            const hasAdvancedPartner = lag > 0 && nations.some(o =>
                !o.isDead && o.id !== n.id && (o.tech || 0) > n.tech
                && (n.allies.includes(o.id) || isNeighbor(n, o)));
            if (hasAdvancedPartner) gain *= 1.5;
            n.researchPoints = (n.researchPoints || 0) + gain;
            const nextTech = n.tech + 1;
            const requiredYear = nextTech === 1 ? 0
                : nextTech === 2 ? 1700 : nextTech === 3 ? 1900 : 2020;
            const threshold = 9 * Math.pow(nextTech, 1.6);
            // 先行国が既に持つ技術は、年代ゲートを最大120年緩める。
            const effectiveRequiredYear = lag > 0 ? requiredYear - 120 : requiredYear;
            if (n.researchPoints >= threshold && year >= effectiveRequiredYear
                && n.gdp > 1400 * nextTech) {
                n.researchPoints -= threshold;
                n.tech++;
                if (n.tech > worldMaxTech) worldMaxTech = n.tech;
                log(`${n.name}の技術レベルが「${TECH_LEVELS[n.tech]}」に向上しました！`, "log-info");
                n.addHistory(`技術向上: ${TECH_LEVELS[n.tech]}`);
            }
        }
        // 戦車・艦船にも産業規模に応じた保有上限を設ける。
        const tankCap = Math.floor(20 + n.industry * 1.6 + n.tiles.length * 0.4);
        if (n.tech >= 2 && milBudget > 100 && n.tanks < tankCap) {
            n.tanks++;
            milBudget -= 50;
        }
        
        // 海軍建造 (技術レベル2以上かつ海岸線がある場合)
        const navalTechReady = isIsolationistNation(n) ? n.tech >= 1 : n.tech >= 2;
        const navalBudget = isIsolationistNation(n) ? 80 : 150;
        const navalTarget = isIsolationistNation(n) ? 12 + n.tech * 12 : 0;
        const shipCap = Math.floor(15 + n.industry * 0.9 + n.tiles.length * 0.25);
        if (navalTechReady && milBudget > navalBudget && n.isCoastal() && n.ships < shipCap && (isIsolationistNation(n) ? n.ships < navalTarget : true)) {
            n.ships++;
            milBudget -= isIsolationistNation(n) ? 60 : 100;
        }

        // 重心計算
        n.updateCentroid();

        totalPop += n.pop;
    });
    lastTotalPop = totalPop;

    // 2. 外交フェーズ / 国内政治フェーズ
    if (activeScenario === 'GRACEFUL_US') {
        const us = nations[0];
        if (us && !us.isDead) {
            simulateDomesticPolitics(us);
        }
        // Skip normal diplomacy
        return; 
    }

    // 同盟ブロックから滅亡国を除去し、盟主継承を行う。
    cleanupAlliances();

    // 国際機関の管理と効果
    manageInternationalOrganizations();

    // インターナショナルの管理
    manageTheInternational();

    // 連合国（非社会主義・民主主義国家同盟）の管理
    manageAlliedNations();

    // 分割協定（秘密協定・共同侵攻）の管理
    managePartitionPacts();

    hegemonId = -1;
    let maxScore = -1;
    // 傀儡国の合計を宗主国ごとに1回だけ集計する（従来は国家×国家の走査）。
    const puppetTotals = {};
    nations.forEach(p => {
        if (p.isPuppet && !p.isDead) {
            let agg = puppetTotals[p.masterId];
            if (!agg) agg = puppetTotals[p.masterId] = { gdp: 0, pop: 0, mil: 0, tiles: 0 };
            agg.gdp += p.gdp;
            agg.pop += p.pop;
            agg.mil += p.getMilitaryPower();
            agg.tiles += p.tiles.length;
        }
    });
    nations.forEach(n => {
        if (!n.isDead) {
            // Calculate total power including puppets
            let totalGdp = n.gdp;
            let totalPop = n.pop;
            let totalMil = n.getMilitaryPower();
            let totalTiles = n.tiles.length;

            if (!n.isPuppet) {
                const agg = puppetTotals[n.id];
                if (agg) {
                    totalGdp += agg.gdp;
                    totalPop += agg.pop;
                    totalMil += agg.mil;
                    totalTiles += agg.tiles;
                }
            }

            // Score = GDP + (Pop/100) + (Mil*10) + (Tiles*50)
            const score = totalGdp + (totalPop / 100) + (totalMil * 10) + (totalTiles * 50);
            if (score > maxScore) {
                maxScore = score;
                hegemonId = n.id;
            }
        }
    });

    hegemonStatus = "";
    if (hegemonId !== -1) {
        const h = nations.find(n => n.id === hegemonId);
        if (h && totalLandTiles > 0) {
             // Calculate total tiles including puppets for hegemony status
             let totalHegemonTiles = h.tiles.length;
             const agg = puppetTotals[h.id];
             if (agg) totalHegemonTiles += agg.tiles;

             const ratio = totalHegemonTiles / totalLandTiles;
             // ユーザー要望により閾値を緩和
             if (ratio >= 0.50) hegemonStatus = "秩序維持国";
             else if (ratio >= 0.30) hegemonStatus = "世界覇権国";
             else if (ratio >= 0.10) hegemonStatus = "地域覇権国";
             else hegemonStatus = "列強";
        } else {
             hegemonStatus = "列強";
        }
    }

    // 連邦・合衆国の形成 (上位3カ国以外が対象、脅威に対抗)
    if (worldTension > 50 || hegemonId !== -1) {
        // スコア順にソートして上位3つを特定
        const sortedNations = nations.filter(n => !n.isDead).map(n => {
             // 簡易スコア計算
             const s = n.gdp + (n.pop/100) + (n.getMilitaryPower()*10) + (n.tiles.length*50);
             return { id: n.id, score: s };
        }).sort((a,b) => b.score - a.score);
        
        const top3Ids = sortedNations.slice(0, 3).map(d => d.id);

        // ランダムに1カ国選んで合併判定
        const potentialMergers = nations.filter(n => !n.isDead && !n.isPuppet && !top3Ids.includes(n.id));
        if (potentialMergers.length > 0) {
            const n1 = potentialMergers[Math.floor(Math.random() * potentialMergers.length)];
            
            // 同じ宗教を持つ隣接国を探す
            // 重いので簡易チェック (全探索せず、neighborsリストもないので、数回サンプリング)
            for (let i = 0; i < 20; i++) {
                if (n1.tiles.length === 0) break;
                const tile = n1.tiles[Math.floor(Math.random() * n1.tiles.length)];
                const cx = tile % width;
                const cy = Math.floor(tile / width);
                let neighborId = -1;
                
                [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
                    let nx=cx+dx, ny=cy+dy;
                    if(nx>=0 && nx<width && ny>=0 && ny<height) {
                        let nIdx = ny*width+nx;
                        if(ownerGrid[nIdx] !== -1 && ownerGrid[nIdx] !== n1.id) {
                            neighborId = ownerGrid[nIdx];
                        }
                    }
                });

                if (neighborId !== -1) {
                    const n2 = nations.find(n => n.id === neighborId);
                    if (n2 && !n2.isDead && !n2.isPuppet && !top3Ids.includes(n2.id)) {
                        if (n1.religion === n2.religion && !n1.atWarWith.includes(n2.id)) {
                            // 合併実行 (低確率)
                            let mergerChance = 0.005;
                            if (activeScenario === 'QUIET_SPARKS') mergerChance = 0.0005;

                            if (Math.random() < mergerChance) {
                                log(`連邦形成: 共通の脅威に対抗するため、${n1.name}と${n2.name}は${n1.religion}の旗印のもとに統合しました！`, "log-peace");
                                n1.addHistory(`連邦形成: ${n2.name}と統合`);
                                n2.addHistory(`連邦形成: ${n1.name}と統合`);

                                // n2をn1に吸収
                                const n2Tiles = [...n2.tiles];
                                n2Tiles.forEach(t => {
                                    ownerGrid[t] = n1.id;
                                    n1.tiles.push(t);
                                });
                                n2.tiles = [];

                                n2.cities.forEach(c => {
                                    c.nationId = n1.id;
                                    n1.cities.push(c);
                                });
                                n2.cities = [];

                                n1.gdp += n2.gdp;
                                n1.pop += n2.pop;
                                n1.soldiers += n2.soldiers;
                                n1.tanks += n2.tanks;
                                n1.ships += n2.ships;

                                n2.isDead = true;
                                n2.pop = 0;

                                // 体制変更と改名
                                n1.stateStruct = '連邦国家';
                                // 民主主義なら確率で合衆国化（大統領制へ）、それ以外は連邦共和国（議院内閣制など）
                                if (n1.sysBroad === '民主主義') {
                                    if (Math.random() < 0.2) {
                                        // 20%の確率で合衆国 (United States)
                                        n1.sysDetailed = '大統領制';
                                        n1.govType = '大統領制';
                                    } else {
                                        // 80%の確率で連邦共和国 (Federation) - 議院内閣制をベースにする
                                        n1.sysDetailed = '議院内閣制';
                                        n1.govType = '議院内閣制';
                                    }
                                }
                                
                                n1.updateName();
                                n1.stability = Math.min(100, n1.stability + 20); // 結束による安定化
                                
                                // 戦争状態の引継ぎ
                                n2.atWarWith.forEach(eid => {
                                    if (!n1.atWarWith.includes(eid)) {
                                        n1.atWarWith.push(eid);
                                        const enemy = nations.find(e => e.id === eid);
                                        if (enemy && !enemy.atWarWith.includes(n1.id)) enemy.atWarWith.push(n1.id);
                                    }
                                });

                                break; // 1ターンに1回のみ
                            }
                        }
                    }
                }
            }
        }
    }

    nations.forEach(n => {
        if (n.isDead) return;

        applyYearlyRelationDrift(n);

        // 覇権国（秩序維持国）の場合、秩序維持モード
        if (n.id === hegemonId && hegemonStatus === "秩序維持国") {
            // 自国または自国の傀儡国が当事国の戦争には介入しない。
            const hegemonPuppetIds = new Set(
                nations
                    .filter(p => p.isPuppet && p.masterId === n.id && !p.isDead)
                    .map(p => p.id)
            );

            // 第三国間の戦争にのみ介入して停戦させる (仲介)
            nations.forEach(other => {
                const otherIsProtected = other.id === n.id || hegemonPuppetIds.has(other.id);
                if (!otherIsProtected && !other.isDead && other.atWarWith.length > 0) {
                    // 自分との戦争は除く
                    const enemies = other.atWarWith.filter(eId => eId !== n.id);
                    enemies.forEach(eId => {
                        const enemy = nations.find(en => en.id === eId);
                        const enemyIsProtected = enemy &&
                            (enemy.id === n.id || hegemonPuppetIds.has(enemy.id));
                        if (enemy && !enemy.isDead && !enemyIsProtected) {
                            // 強制的に白紙講和
                            // Log only once per pair (check if they are still at war)
                            if (other.atWarWith.includes(eId)) {
                                concludePeace(other, enemy, 'WHITE_PEACE');
                                log(`秩序維持: 覇権国${n.name}の仲介により、${other.name}と${enemy.name}は停戦しました。`, "log-peace");
                            }
                        }
                    });
                }
            });
            
            // 覇権国（秩序維持国）は自ら宣戦布告しない（反乱鎮圧などは除く）
            return;
        }

        // 外交併合: 傀儡国を併合
        if (!n.isPuppet) {
            const myPuppets = nations.filter(p => p.isPuppet && p.masterId === n.id && !p.isDead);
            myPuppets.forEach(p => {
                // 10年以上経過かつ宗主国の安定度が高い場合
                if (year - p.puppetSince > 10 && n.stability > 70 && Math.random() < 0.005) {
                    log(`外交併合: ${n.name}は長年の属国である${p.name}を完全に併合しました。`, "log-peace");
                    n.addHistory(`外交併合: ${p.name}を統合`);
                    
                    // 領土統合
                    const pTiles = [...p.tiles];
                    pTiles.forEach(t => {
                        ownerGrid[t] = n.id;
                        n.tiles.push(t);
                    });
                    p.tiles = [];
                    
                    // 都市統合
                    p.cities.forEach(c => {
                        c.nationId = n.id;
                        n.cities.push(c);
                    });
                    p.cities = [];

                    p.isDead = true;
                    p.pop = 0;
                    n.stability = Math.min(100, n.stability + 10);
                }
            });
        }
        
        // 同盟の結成と維持は外交対象とは別に毎年判定する。
        maintainAlliances(n);
        tryFormAlliance(n);
        // 傀儡圧力スロット（通常外交とは独立）。
        evaluatePuppetPressure(n);
        if (n.isDead) return;

        // 和平判定: 交戦ペア全件を、対象選択や早期returnより前に判定する。
        // 二重判定を避けるため小さいID側からだけ呼ぶ。
        [...n.atWarWith].forEach(enemyId => {
            if (n.id > enemyId) return;
            const enemy = nations.find(other => other.id === enemyId);
            if (enemy && !enemy.isDead) evaluatePeacePair(n, enemy);
        });
        if (n.isDead) return;

        // 本土所在島を占領している国は、島国の最優先開戦対象にする。
        // 通常のランダム選択に任せると、関係が良い国を引いたターンは
        // 防衛戦が先送りされるため、該当国を必ず選ぶ。
        const homeIslandTiles = getHomeIslandTiles(n);
        const homeIslandEnemy = homeIslandTiles.size > 0
            ? nations.find(other =>
                other.id !== n.id && !other.isDead
                && !n.atWarWith.includes(other.id)
                && other.tiles.some(tile => homeIslandTiles.has(tile))
            )
            : null;

        // 対象国を選ぶ。本土を侵されている場合は防衛を最優先し、
        // それ以外は国境・脅威・関係・共通の敵を総合評価する。
        const target = homeIslandEnemy || chooseNationAITarget(n);
        
        if (!target || target.id === n.id || target.isDead) return;

        // 関係値初期化
        if (n.relations[target.id] === undefined) n.relations[target.id] = 0;

        // 同盟の形成と維持
        if (!n.isPuppet && !target.isPuppet) {
            // 自由主義国の判定 (民主主義または立憲君主制)
            const isLiberal = (nat) => (nat.sysBroad === '民主主義' || nat.sysDetailed === '立憲君主制');
            
            // 自由主義国が少ない場合の「連合国」結成ロジック
            const liberalNations = nations.filter(nat => !nat.isDead && isLiberal(nat));
            const totalNations = nations.filter(nat => !nat.isDead).length;
            const liberalRatio = liberalNations.length / (totalNations || 1);
            
            if (liberalRatio < 0.3 && isLiberal(n) && isLiberal(target)) {
                // 関係が良好なら「連合国」として結集しやすい
                if (!n.allies.includes(target.id) && n.relations[target.id] > 60 && !n.atWarWith.includes(target.id)) {
                    if (Math.random() < 0.2) {
                        const existingAllies = alliances.find(a => a.id === alliedNationsId || a.name === "連合国");
                        if (existingAllies) {
                            // 既存の「連合国」に加入
                            if (n.allianceId === -1 && target.allianceId === existingAllies.id) {
                                formAlliance(n, target);
                            } else if (target.allianceId === -1 && n.allianceId === existingAllies.id) {
                                formAlliance(n, target);
                            } else if (n.allianceId === -1 && target.allianceId === -1) {
                                // 両方未加入なら片方を加入させてからもう片方を呼ぶ (formAllianceの仕様に合わせる)
                                formAlliance(n, target);
                                const newA = alliances.find(a => a.members.includes(n.id) && a.members.includes(target.id));
                                if (newA) newA.name = "連合国";
                            } else {
                                formAlliance(n, target);
                            }
                        } else {
                            // 新規に「連合国」を結成
                            formAlliance(n, target);
                            const newA = alliances.find(a => a.members.includes(n.id) && a.members.includes(target.id));
                            if (newA) {
                                newA.name = "連合国";
                                log(`自由主義の危機: ${n.name}と${target.name}は自由を守るため「連合国」を結成しました。`, "log-peace");
                            }
                        }
                    }
                }
            }

            // 通常の同盟結成・維持は、外交対象の選択とは独立した
            // tryFormAlliance / maintainAlliances で毎年判定する。
            // （外交対象は交戦相手が最優先になるため、ここで判定すると
            //   共通の敵がいる戦時ほど同盟が結べなかった）
        }

        // 関係変動要因 (より過激に)
        const isMegaNations = activeScenario === 'MEGA_NATIONS';
        let change = (Math.random() - 0.5) * (isMegaNations ? 2 : 5);
        if (n.religion === target.religion) change += isMegaNations ? 1.5 : 5;
        else change -= isMegaNations ? 1.5 : 5;

        // 政治体制が同じなら親近感。詳細政体まで同じならさらに。
        if (n.sysBroad === target.sysBroad) change += isMegaNations ? 1 : 3;
        if (n.sysDetailed === target.sysDetailed) change += isMegaNations ? 0.5 : 1.5;
        // 政体の外交傾向（民主・立憲は開かれ、軍事・崇拝体制は閉じる）
        change += (getRegimeProfile(n).diplomacy - 1) * (isMegaNations ? 1 : 2);

        // 同じ国際機構に加盟していれば親近感
        const sameOrg = organizations.some(org =>
            org.name !== UNITED_NATIONS_NAME && org.members.includes(n.id) && org.members.includes(target.id)
        );
        if (sameOrg) change += 2;
        
        // Grand Empire: Hated by everyone
        if (n.isGrandEmpire) change -= 2.0;
        // パラノイアな指導者は相手を脅威とみなし、関係が毎年悪化する。
        if (n.leaderParanoia) change -= 6;
        if (leaderTraitOf(n)?.relationDrift) change += leaderTraitOf(n).relationDrift;

        // 世界の緊張感による悪化
        change -= (worldTension / 20);
        
        // 隣接していると摩擦が起きやすい
        let neighbor = isNeighbor(n, target);
        if (neighbor) change -= 3;

        // ボーダーインシデント (突発的な悪化)
        if (neighbor && Math.random() < (isMegaNations ? 0.01 : 0.05)) {
            change -= 40;
            log(`偶発的衝突: ${n.name}と${target.name}の間で緊張が高まっています！`, "log-war");
        }

        n.relations[target.id] = clamp(n.relations[target.id] + change, -100, 100);
        // 外交評価は完全な一方通行にせず、相手側にも少し伝播させる。
        // これにより、片方だけが友好／敵視する不自然な関係を減らす。
        const reciprocal = target.relations[n.id] ?? 0;
        target.relations[n.id] = clamp(reciprocal * 0.82 + n.relations[target.id] * 0.18, -100, 100);

        // 傀儡国と宗主国の関係は常に100に固定/維持
        if ((n.isPuppet && n.masterId === target.id) || (target.isPuppet && target.masterId === n.id)) {
            n.relations[target.id] = 100;
            target.relations[n.id] = 100;
            return;
        }
        // 傀儡国同士の関係も良好に保つ
        if (n.isPuppet && target.isPuppet && n.masterId === target.masterId && n.masterId !== -1) {
            n.relations[target.id] = Math.max(50, n.relations[target.id]);
            target.relations[n.id] = Math.max(50, target.relations[n.id]);
        }

        // 戦争判定 (閾値を下げ、好戦的に)
        // 隣接しているか、あるいは海軍力があり両者が沿岸国であれば宣戦布告可能
        const canNavalInvade = (n.tech >= 3 && n.ships >= 20 && n.isCoastal() && target.isCoastal());
        const hasHomeIslandEnemy = homeIslandEnemy?.id === target.id;
        // 孤立主義国の対外行動は大幅に抑制するが、最低限の領土欲は残す。
        if (isDefensiveNation(n) && !isNeighbor(n, target) && !hasHomeIslandEnemy && Math.random() > 0.05) return;

        // 経済大国(GDP>3000かつ自国の1.5倍以上)への攻撃は、軍事大国(軍事力1.5倍)か野心(帝国)、あるいは激怒(関係<-90)が必要
        if (target.gdp > 3000 && target.gdp > n.gdp * 1.5) {
             const isMilSuper = n.getMilitaryPower() > target.getMilitaryPower() * 1.5;
             // 攻撃側が軍事大国でもなく、野心的な帝国でもなく、関係が最悪でもない場合は戦争を回避
             if (!hasHomeIslandEnemy && !isMilSuper && !n.isGrandEmpire && n.relations[target.id] > -90) {
                 return; 
             }
        }

        // 民主主義国同士の平和 (Democratic Peace Theory)
        // 双方が民主主義の場合、よほどの対立(関係<-80)や野心がない限り戦争を回避する
        if (n.sysBroad === '民主主義' && target.sysBroad === '民主主義') {
            if (n.relations[target.id] > -80 && !n.isGrandEmpire && !hasHomeIslandEnemy) {
                return;
            }
        }
        
        let warThreshold = isDefensiveNation(n) ? -85 : -50;
        // 政体の戦争傾向。軍事政権は開戦の敷居が低く、民主制は高い。
        warThreshold += (getRegimeProfile(n).war - 1) * 10;
        // パラノイアな指導者は開戦の敷居が低い（閾値が高いほど開戦しやすい）。
        if (n.leaderParanoia) warThreshold += 15;
        if (leaderTraitOf(n)?.warThreshold) warThreshold += leaderTraitOf(n).warThreshold;
        if (isDefensiveNation(n) && !isNeighbor(n, target)) warThreshold = -95;
        let isColdWar = false;

        if (isMegaNations) warThreshold = -70;

        if (activeScenario === 'QUIET_SPARKS') {
            warThreshold = -70; 
            
            const isMajor = n.tiles.length > 50 || n.gdp > 2000;
            const targetIsMajor = target.tiles.length > 50 || target.gdp > 2000;

            if (isMajor) {
                warThreshold = -85;
                if (targetIsMajor) {
                     warThreshold = -95;
                     isColdWar = true;
                }
            }
        }

        const isHomeIslandDefenseWar = hasHomeIslandEnemy;
        if ((isHomeIslandDefenseWar || n.relations[target.id] < warThreshold)
            && (isHomeIslandDefenseWar || neighbor || canNavalInvade)
            && (isHomeIslandDefenseWar || !isInTruce(n, target))
            && !isPowerGuardBlocked(n, target, n.relations[target.id], isHomeIslandDefenseWar)
            && (isHomeIslandDefenseWar || shouldOpenAnotherWar(n, target))
            && (isHomeIslandDefenseWar
                || Math.random() < relationWarChance(n, target, n.relations[target.id], warThreshold))) {
                if (!n.atWarWith.includes(target.id)) {
                // 傀儡国は主人に逆らわない
                if (n.isPuppet && n.masterId === target.id) return;
                // 主人は傀儡国を攻撃しない
                if (target.isPuppet && target.masterId === n.id) return;
                // 傀儡国同士は戦わない
                if (n.isPuppet && target.isPuppet && n.masterId === target.masterId && n.masterId !== -1) return;
                // 同盟国には攻撃しない (関係が極悪でない限り)
                if (!isHomeIslandDefenseWar && n.allies.includes(target.id) && n.relations[target.id] > -50) return;

                declareWar(n, target);
            }
        } else if (activeScenario === 'QUIET_SPARKS' && isColdWar && n.relations[target.id] < -60 && (neighbor || canNavalInvade)) {
             // Cold War Tension
             if (!n.atWarWith.includes(target.id) && Math.random() < 0.005) {
                 worldTension = Math.min(100, worldTension + 0.5);
             }
        }

        // 野心による開戦 (圧倒的有利な場合)
        let ambitionThreshold = 2.0;
        let ambitionChance = 0.05 * getRegimeProfile(n).war * (n.leaderParanoia ? 2 : 1)
            * (leaderTraitOf(n)?.ambitionMul || 1);
        if (n.isGrandEmpire) {
            ambitionThreshold = 1.2;
            ambitionChance = 0.2; // Very aggressive
        }

        if (activeScenario === 'QUIET_SPARKS') {
            ambitionChance /= 5;
            ambitionThreshold += 1.0;
        }
        if (isMegaNations) {
            ambitionThreshold = n.isGrandEmpire ? 1.7 : 2.5;
            ambitionChance = n.isGrandEmpire ? 0.04 : 0.01;
        }

        if (isDefensiveNation(n)) {
            // 孤立主義国は国境防衛を優先し、よほど有利でも攻勢に出にくい。
            ambitionThreshold += 1.0;
            ambitionChance *= 0.05;
        }

        const ambitionUtilityMul = clamp(0.35 + warUtility(n, target) * 0.45, 0.08, 2.2);
        if ((neighbor || canNavalInvade) && shouldOpenAnotherWar(n, target) && !isInTruce(n, target)
            && n.getMilitaryPower() > target.getMilitaryPower() * ambitionThreshold
            && Math.random() < ambitionChance * ambitionUtilityMul) {
            if (!n.atWarWith.includes(target.id)) {
                // 傀儡国は主人に逆らわない
                if (n.isPuppet && n.masterId === target.id) return;
                // 主人は傀儡国を攻撃しない
                if (target.isPuppet && target.masterId === n.id) return;
                // 傀儡国同士は戦わない
                if (n.isPuppet && target.isPuppet && n.masterId === target.masterId && n.masterId !== -1) return;
                // 同盟国には攻撃しない
                if (n.allies.includes(target.id)) return;

                log(`野心: ${n.name}は${target.name}への領土拡大の好機を見出しました！`, "log-war");
                declareWar(n, target);
            }
        }

        // 傀儡圧力は evaluatePuppetPressure スロットで判定する。
        // 自国の島に外国領が存在する場合は、孤立主義でも即時に排除戦争へ移行する。
        if (isDefensiveNation(n) && hasHomeIslandEnemy && !n.atWarWith.includes(target.id)) {
            n.isolationWarTargets = n.isolationWarTargets || {};
            n.isolationWarTargets[target.id] = true;
            n.relations[target.id] = -100;
            declareWar(n, target, false, true);
        }
        // 和平判定は evaluatePeacePair で交戦ペア全件を毎年判定する（下記）。
    });

    // 3. 戦争フェーズ
    // 宗主国と傀儡国、および傀儡国同士の間の不正な交戦状態をクリーンアップ
    nations.forEach(n => {
        if (n.isDead) return;
        n.atWarWith = n.atWarWith.filter(enemyId => {
            const enemy = nations.find(e => e.id === enemyId);
            if (!enemy || enemy.isDead) return false;
            if ((n.isPuppet && n.masterId === enemy.id) || (enemy.isPuppet && enemy.masterId === n.id) || (n.isPuppet && enemy.isPuppet && n.masterId === enemy.masterId && n.masterId !== -1)) {
                // 相手側のリストからも自分を除去
                enemy.atWarWith = enemy.atWarWith.filter(id => id !== n.id);
                return false;
            }
            return true;
        });
    });

    nations.forEach(attacker => {
        if (attacker.isDead) return;
        
        attacker.atWarWith.forEach(enemyId => {
            const defender = nations.find(n => n.id === enemyId);
            if (!defender || defender.isDead) return;

            // 戦闘処理
            if (isNeighbor(attacker, defender)) {
                battle(attacker, defender);
            } else {
                // 非隣接国への上陸作戦
                if (!isDefensiveNation(attacker) && attacker.tech >= 3 && Math.random() < 0.1) {
                    navalLanding(attacker, defender);
                }
            }
        });
    });
    
    // 滅亡判定
    nations.forEach(n => {
        if (!n.isDead && n.tiles.length === 0) {
            // 滅亡国の名前を地域の記憶へ残し、同じ土地の後継国が引き継げるようにする。
            rememberRegionName(n);
            n.isDead = true;
            log(`${n.name}が滅亡しました！`, "log-war");
            // 戦争状態解除
            nations.forEach(other => {
                other.atWarWith = other.atWarWith.filter(id => id !== n.id);
            });
        }
    });

    // 一度でも高緊張に達した世界が低緊張へ戻った時だけ、平和達成を記録する。
    if (worldTension >= 70) {
        hasExperiencedHighWorldTension = true;
    }
    if (hasExperiencedHighWorldTension && worldTension <= 5 && !isUnitedNationsEstablished) {
        establishUnitedNations();
    }
}

// 同盟名の略称。正式名から決定的に生成するのでセーブ形式は変えず、
// 既存セーブの同盟にもそのまま使える。地図ラベルでは表示スペースに
// 収まれば正式名、収まらなければ略称を表示し、正式名は同盟モーダル・
// 国家パネル・ログで維持する。
// 略すのはアルファベット名だけ（Northern Free Alliance → NFA、
// Iron Axis → IA）。漢字を含む名前は略さず正式名のまま表示する
// （北方自由同盟、鉄枢軸など）。カタカナ地名＋アルファベット語の
// 混在名はアルファベット側として略す（アルフヘイム Treaty → アT）。
function allianceAbbreviation(name) {
    const raw = String(name || '').trim();
    if (!raw) return raw;
    // 漢字を含む名前は略さない。
    if (/[\u4e00-\u9fff]/.test(raw)) return raw;
    // 同名回避で付いた結成年と連番は略称には含めない。
    const core = raw.replace(/^\d+年/, '').replace(/・\d+$/, '');
    if (!/[A-Za-z]/.test(core)) return raw;
    const parts = core.split(/[\s\-・]+/).filter(Boolean);
    if (parts.length < 2) return core;
    return parts.map(part => {
        const latin = part.match(/[A-Za-z]/);
        // ラテン文字の語は頭文字を大文字で。カタカナの地名が
        // 混ざる場合はその先頭1字を拾う（アルフヘイム Treaty → アT）。
        return latin ? latin[0].toUpperCase() : [...part][0];
    }).join('');
}

// 地図ラベル用の正式名。同名回避で付いた結成年と連番は表示しない。
function allianceDisplayName(name) {
    return String(name || '').trim().replace(/^\d+年/, '').replace(/・\d+$/, '');
}

// 地図ラベルで正式名が収まらないときだけ使う短い名前。
// アルファベット名は大文字略称（NFA等）。漢字名は普段は略さないが、
// 表示スペースに収まらない場合の例外として漢字略称を使う
// （北方自由同盟 → 北自盟、鉄枢軸 → 鉄枢）。
function allianceShortLabel(name) {
    const raw = allianceDisplayName(name);
    if (!raw) return raw;
    if (!/[\u4e00-\u9fff]/.test(raw)) return allianceAbbreviation(raw);
    const suffixMap = [
        ['条約機構', '条'], ['聖同盟', '盟'], ['防衛圏', '防圏'],
        ['共同体', '共'], ['ブロック', 'ブ'], ['社会主義', '社'],
        ['条約', '条'], ['同盟', '盟'], ['盟約', '盟'], ['軍盟', '盟'],
        ['枢軸', '枢'], ['陣営', '陣'], ['連合', '連'], ['協定', '協'],
        ['圏', '圏'], ['盟', '盟']
    ];
    let core = raw;
    let suffix = '';
    for (const [word, short] of suffixMap) {
        if (core.length > word.length && core.endsWith(word)) {
            core = core.slice(0, -word.length);
            suffix = short;
            break;
        }
    }
    const knownWords = ['社会主義', '北方', '南方', '東方', '西方', '中央',
        '海洋', '砂漠', '自由', '王冠', '秩序'];
    // 語尾がなく短い名前（連合国など）はそのまま。
    if (!suffix && [...raw].length <= 3) return raw;
    let head = '';
    if (core.includes('・')) {
        // 二国間名は各国の頭文字を拾う（翼門・雲海 → 翼雲）。
        head = core.split('・').filter(Boolean).map(part => [...part][0]).join('');
    } else {
        let rest = core;
        while (rest.length > 0 && [...head].length < 3) {
            const known = knownWords.find(word => rest.startsWith(word));
            if (known) {
                head += [...known][0];
                rest = rest.slice(known.length);
                continue;
            }
            // 地名など未知の語のまとまりは、先頭2字まで拾う
            // （蒼都条約 → 蒼都条、朝霧原同盟 → 朝霧盟）。
            let run = '';
            while (rest.length > 0 && !knownWords.some(word => rest.startsWith(word))) {
                run += [...rest][0];
                rest = [...rest].slice(1).join('');
            }
            head += [...run].slice(0, 2).join('');
        }
    }
    const short = head + suffix;
    return [...short].length < [...raw].length ? short : raw;
}

// 地図ラベル（同盟名・国名）の基本文字サイズ（地図座標系）。
// 領土の最大連結成分が広いほど大きく、狭いほど小さくなるよう、
// 成分サイズの平方根で滑らかに効かせる（線形だと小さい領土では
// ほぼ一律になり、大きい領土で頭打ちが早かった）。
// 画面上（ズーム1倍）の目安は、同盟名（emphasis 1.15）で
// 30タイル約11px、400タイル約14px、2500タイル約20px、
// 10000タイル約29px（上限）。国名はその約87%で下限約9px。
// ズームにも緩やかに追随させる（画面上は zoom^0.35 倍）。
// 文字のカメラ追従設定は角度だけの話で、サイズの大小は
// 設定によらず常に行う。
// 正式名/略称の切り替え判定は
// allianceLabelLayout 側で表示スペースに対して行うため、
// この基本サイズを変えても切り替えの閾値（下限約8px）は変わらない。
function mapLabelFontSize(componentSize, mapScaleValue, zoom, emphasis) {
    const comp = Number.isFinite(componentSize) && componentSize > 0 ? componentSize : 0;
    const scale = Number.isFinite(mapScaleValue) && mapScaleValue > 0 ? mapScaleValue : 1;
    const z = clamp(Number.isFinite(zoom) && zoom > 0 ? zoom : 1, 0.5, 10);
    const emph = Number.isFinite(emphasis) && emphasis > 0 ? emphasis : 1;
    const screenSize = clamp(8.5 + Math.sqrt(comp) * 0.17, 9, 26) * emph;
    const zoomFactor = Math.pow(z, 0.35);
    return screenSize * zoomFactor / (scale * z);
}

// 正式名を表示できるかの判定と、そのときの文字サイズ倍率。
// 正式名が基本で、表示スペースに収まらない場合は文字を
// minFontSize（画面上で読める下限）まで縮小して正式名を維持する。
// 下限まで縮めても収まらないくらい狭いときだけ略称にする。
// 境界付近で毎フレーム切り替わってちらつかないよう、前回正式名
// だった場合は下限を少し割り込むまで維持し、略称から戻るときは
// 余裕がある場合だけ戻す。
function allianceLabelLayout(textWidth, availableWidth, fontSize, minFontSize, wasFormal) {
    if (!(textWidth > 0) || !(availableWidth > 0) || !(fontSize > 0)) {
        return { useFormal: false, fontScale: 1 };
    }
    // 正式名を表示スペースに収めるのに必要な文字サイズ倍率。
    const neededScale = Math.min(1, availableWidth / textWidth);
    // 下限まで縮めたときの倍率。これ未満の縮小が必要なら略称。
    const floorScale = Math.min(1, minFontSize / fontSize);
    let threshold = floorScale;
    if (wasFormal === true) threshold = floorScale * 0.92;
    else if (wasFormal === false) threshold = floorScale * 1.08;
    const useFormal = neededScale >= threshold;
    return { useFormal, fontScale: useFormal ? neededScale : 1 };
}

// 同盟名の生成。結成時の構成国・盟主・地域・理念・時代感から名前を決める。
// 既存セーブの同盟名はそのまま維持し、新規結成（と二国間名からの拡大改称）にだけ適用する。
function allianceCapitalPlace(n) {
    const city = (n.cities && n.cities[0] && n.cities[0].name) || '';
    // 首都名の末尾の市・府・都・京・港・要塞等は地名として使うとき落とす
    // （「蒼都京条約」のような重なりを避ける）。
    const stripped = city.replace(/(要塞|市|府|都|京|港|町|宿|城)$/, '');
    const place = stripped || city;
    return place && place !== n.baseName ? place : (n.baseName || '');
}
function allianceRegionWord(members) {
    const alive = members.filter(n => n && !n.isDead);
    if (!alive.length) return '';
    // 島国同士なら海洋、寒冷地・熱帯・乾燥地は気候、同じ大陸なら方位で地域を表す。
    try {
        if (alive.every(n => typeof n.isIslandNation === 'function' && n.isIslandNation())) return '海洋';
    } catch (e) { /* 判定できない場合は次の材料へ */ }
    const climates = alive.map(n => {
        const c = n.cities && n.cities[0];
        return c && Number.isInteger(climateGrid[c.tileIdx]) ? climateGrid[c.tileIdx] : 3;
    });
    if (climates.every(c => c === 4 || c === 5 || c === 6)) return '北方';
    if (climates.every(c => c === 1)) return '南方';
    if (climates.every(c => c === 2)) return '砂漠';
    const continents = alive.map(n => {
        const c = n.cities && n.cities[0];
        return c && Number.isInteger(continentMap[c.tileIdx]) ? continentMap[c.tileIdx] : -1;
    });
    if (continents[0] >= 0 && continents.every(c => c === continents[0])) {
        const cx = alive.reduce((s, n) => s + (n.centroid?.x || 0), 0) / alive.length;
        const cy = alive.reduce((s, n) => s + (n.centroid?.y || 0), 0) / alive.length;
        const dx = width ? cx / width - 0.5 : 0;
        const dy = height ? cy / height - 0.5 : 0;
        if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) return '中央';
        return Math.abs(dy) >= Math.abs(dx) ? (dy < 0 ? '北方' : '南方') : (dx < 0 ? '西方' : '東方');
    }
    return '';
}
function allianceIdeologyWord(members) {
    const alive = members.filter(n => n && !n.isDead);
    if (!alive.length) return { word: '', suffixes: [] };
    const all = f => alive.every(f);
    const socialist = n => n.sysDetailed === '前衛党独裁'
        || ((n.ecoIdeology || '').includes('計画') || (n.ecoIdeology || '').includes('統制')) && n.sysBroad === '全体主義';
    if (all(socialist)) return { word: '社会主義', suffixes: ['連合', '同盟', '協定', 'ブロック', '陣営', '盟'] };
    if (all(n => n.sysBroad === '民主主義')) return { word: '自由', suffixes: ['同盟', '連合', '共同体', '協定', '盟約', '盟'] };
    if (all(n => (n.sysDetailed || '').includes('君主') || n.sovereign === '君主' || n.sysDetailed === '帝国'))
        return { word: '王冠', suffixes: ['同盟', '連合', '協定', '盟約', '盟'] };
    if (all(n => (n.sysDetailed || '').includes('神権') || n.sovereign === '宗教指導者')
        || (alive[0].religion && all(n => n.religion === alive[0].religion) && alive.length > 1 && Math.random() < 0.5))
        return { word: alive[0].religion || '聖', suffixes: ['同盟', '連合', '協定', '聖同盟', '盟約'] };
    if (all(n => n.aiDoctrine === 'AGGRESSIVE' || (n.sysDetailed || '').includes('軍事') || n.sovereign === '軍部'))
        return { word: '鉄', suffixes: ['枢軸', '同盟', '防衛圏', '盟', '軍盟'] };
    if (all(n => n.sysBroad === '全体主義')) return { word: '秩序', suffixes: ['同盟', '連合', '防衛圏', '盟', '圏'] };
    return { word: '', suffixes: [] };
}
function generateAllianceName(members) {
    const alive = members.filter(n => n && !n.isDead);
    if (!alive.length) return '同盟';
    const kanji = alive.some(n => n.cultureType === 'KANJI');
    const leader = [...alive].sort((a, b) => (b.gdp || 0) - (a.gdp || 0))[0];
    const place = allianceCapitalPlace(leader);
    const region = allianceRegionWord(alive);
    const ideo = allianceIdeologyWord(alive);
    const modern = Math.max(...alive.map(n => n.tech || 0)) >= 2; // 工業化以降は条約機構・防衛圏らしい語尾も使う
    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    const candidates = [];
    const add = (name, w) => { if (name) candidates.push({ name, w }); };
    if (!kanji) {
        // アルファベット文化圏も漢字側と同じ材料（首都地名・地域・理念・時代感）で
        // 候補を競わせる。以前は候補が数個しかなく「◯◯-◯◯ Pact」に偏っていた。
        const regionEn = { '北方': 'Northern', '南方': 'Southern', '東方': 'Eastern', '西方': 'Western', '中央': 'Central', '海洋': 'Maritime', '砂漠': 'Desert' }[region] || '';
        const ideoEn = { '自由': 'Free', '鉄': 'Iron', '社会主義': 'Socialist', '王冠': 'Crown', '秩序': 'Order', '聖': 'Holy',
            '太陽神教': 'Solar', '海霊信仰': 'Oceanic', '機械崇拝': 'Machine', '自然の秩序': 'Verdant', '混沌': 'Chaos', '虚無': 'Void' }[ideo.word] || '';
        const ideoSuffixesEn = {
            '自由': ['Alliance', 'League', 'Community', 'Accord', 'Entente', 'Concord', 'Covenant'],
            '社会主義': ['Union', 'Bloc', 'Alliance', 'Accord', 'Compact'],
            '王冠': ['League', 'Alliance', 'Entente', 'Accord', 'Concord'],
            '鉄': modern ? ['Axis', 'Bloc', 'Alliance', 'Defense Sphere', 'Shield'] : ['Axis', 'Bloc', 'Alliance'],
            '秩序': modern ? ['Bloc', 'Union', 'Alliance', 'Defense Sphere', 'Concord'] : ['Bloc', 'Union', 'Alliance', 'Concord']
        }[ideo.word] || ['League', 'Alliance', 'Covenant', 'Accord', 'Concord', 'Compact'];
        // 二国間は国名を並べる形も残すが、語尾は性格と時代で変える（Pactは候補の一つにすぎない）。
        if (alive.length === 2) {
            add(`${alive[0].baseName}-${alive[1].baseName} ${pick(['Alliance', 'Accord', 'Entente', 'League', 'Pact'])}`, 2);
        }
        add(`${place} ${pick(['Treaty', 'Accord', 'Entente', 'Concord', 'Compact', 'Covenant'])}`, 3);
        if (modern) add(`${place} ${pick(['Treaty Organization', 'Defense Organization', 'Security Community'])}`, 2);
        if (regionEn) {
            add(`${regionEn} ${pick(['Alliance', 'League', 'Union', 'Confederation', 'Accord', 'Concord', 'Federation'])}`, 3);
            add(`${regionEn} Shield`, 1);
            if (modern) add(`${regionEn} ${pick(['Defense Bloc', 'Security Community', 'Coalition'])}`, 1);
            if (ideoEn) add(`${regionEn} ${ideoEn} ${pick(ideoSuffixesEn)}`, 2);
        }
        if (ideoEn) add(`${ideoEn} ${pick(ideoSuffixesEn)}`, 3);
        if (alive.length >= 4) add(`${place} ${pick(['Union', 'Community', 'Commonwealth', 'Confederation', 'Alliance', 'Federation', 'Concord'])}`, 2);
    } else {
        // 二国間は国名を並べる形も残しつつ、首都地名・地域・理念の形と競わせる。
        if (alive.length === 2) {
            add(`${alive[0].baseName}・${alive[1].baseName}同盟`, 2);
            add(`${alive[0].baseName}・${alive[1].baseName}協定`, 1);
            add(`${alive[0].baseName}・${alive[1].baseName}盟約`, 1);
        }
        add(`${place}条約`, 3);
        add(`${place}盟約`, 2);
        if (modern) add(`${place}${pick(['条約機構', '防衛機構', '安全保障機構'])}`, 2);
        if (region) {
            add(`${region}${pick(['同盟', '連合', '協定', '盟約', '共同体', '連邦', '圏'])}`, 3);
            if (modern) add(`${region}${pick(['防衛圏', '安全保障圏', '防衛機構'])}`, 1);
            if (ideo.word) add(`${region}${ideo.word}${pick(ideo.suffixes.length ? ideo.suffixes : ['同盟'])}`, 2);
        }
        if (ideo.word) add(`${ideo.word}${pick(ideo.suffixes.length ? ideo.suffixes : ['同盟'])}`, 3);
        if (alive.length >= 4) add(`${place}${pick(['連合', '共同体', '同盟', '連邦', '盟約'])}`, 2);
    }
    const existing = new Set((typeof alliances !== 'undefined' ? alliances : []).map(a => a.name));
    const fresh = candidates.filter(c => c.w > 0 && !existing.has(c.name));
    const pool = fresh.length ? fresh : candidates.filter(c => c.w > 0);
    let total = pool.reduce((s, c) => s + c.w, 0);
    let roll = Math.random() * total;
    let name = pool[pool.length - 1].name;
    for (const c of pool) { roll -= c.w; if (roll <= 0) { name = c.name; break; } }
    if (existing.has(name)) {
        // 同名が既にある場合は結成年を冠して区別する（例: 1234年◯◯同盟）。
        name = `${year}年${name}`;
        let i = 2;
        while (existing.has(name)) name = `${year}年${pool[0].name}・${i++}`;
    }
    return name;
}
// 二国間名のまま構成国が4カ国以上に広がったら、地域・理念を冠した名前に改称する。
// それ以外の改名はしない（盟主交代や加入・離脱のたびに名前が変わると追いにくいため）。
function maybeRenameAllianceOnExpansion(alliance) {
    if (!alliance || alliance.customName || alliance.members.length < 4) return;
    if (!alliance.name.includes('・') && !alliance.name.includes('-')) return;
    const members = alliance.members.map(id => nations.find(n => n.id === id)).filter(Boolean);
    if (members.length < 4) return;
    const oldName = alliance.name;
    alliance.name = generateAllianceName(members);
    if (alliance.name !== oldName) {
        alliance.addHistory(`同盟「${oldName}」は拡大に伴い「${alliance.name}」に改称しました。`);
        log(`同盟改称: 「${oldName}」は加盟国の拡大に伴い「${alliance.name}」に改称されました。`, "log-peace");
    }
}

function formAlliance(n1, n2) {
    if (n1.allies.includes(n2.id)) return;
    
    // Legacy allies list
    n1.allies.push(n2.id);
    n2.allies.push(n1.id);

    if (n1.allianceId === -1 && n2.allianceId === -1) {
        // Create new alliance block
        const allianceName = generateAllianceName([n1, n2]);
        const newAlliance = new Alliance(allianceIdCounter++, allianceName, n1.id);
        newAlliance.members.push(n2.id);
        n1.allianceId = newAlliance.id;
        n2.allianceId = newAlliance.id;
        alliances.push(newAlliance);
        newAlliance.updateCentroid();
        log(`同盟結成: 新たな軍事ブロック「${allianceName}」が結成されました。`, "log-peace");
    } else if (n1.allianceId !== -1 && n2.allianceId === -1) {
        // n2 joins n1's alliance block
        const alliance = alliances.find(a => a.id === n1.allianceId);
        if (alliance) {
            alliance.members.forEach(mId => {
                const member = nations.find(m => m.id === mId);
                if (member && member.id !== n2.id) {
                    if (!member.allies.includes(n2.id)) member.allies.push(n2.id);
                    if (!n2.allies.includes(member.id)) n2.allies.push(member.id);
                }
            });
            alliance.members.push(n2.id);
            n2.allianceId = alliance.id;
            maybeRenameAllianceOnExpansion(alliance);
            alliance.updateCentroid();
            alliance.addHistory(`${n2.name}が同盟に加入しました。`);
            log(`同盟加入: ${n2.name}が「${alliance.name}」に加入しました。`, "log-peace");
        }
    } else if (n1.allianceId === -1 && n2.allianceId !== -1) {
        // n1 joins n2's alliance block
        const alliance = alliances.find(a => a.id === n2.allianceId);
        if (alliance) {
            alliance.members.forEach(mId => {
                const member = nations.find(m => m.id === mId);
                if (member && member.id !== n1.id) {
                    if (!member.allies.includes(n1.id)) member.allies.push(n1.id);
                    if (!n1.allies.includes(member.id)) n1.allies.push(member.id);
                }
            });
            alliance.members.push(n1.id);
            n1.allianceId = alliance.id;
            maybeRenameAllianceOnExpansion(alliance);
            alliance.updateCentroid();
            alliance.addHistory(`${n1.name}が同盟に加入しました。`);
            log(`同盟加入: ${n1.name}が「${alliance.name}」に加入しました。`, "log-peace");
        }
    } else {
        log(`同盟締結: ${n1.name}と${n2.name}は軍事同盟を締結しました。`, "log-peace");
    }
    
    n1.addHistory(`同盟: ${n2.name}と締結`);
    n2.addHistory(`同盟: ${n1.name}と締結`);
}

function breakAlliance(n1, n2) {
    if (!n1.allies.includes(n2.id)) return;
    n1.allies = n1.allies.filter(id => id !== n2.id);
    n2.allies = n2.allies.filter(id => id !== n1.id);
    
    // Handle Alliance block
    if (n1.allianceId !== -1 && n1.allianceId === n2.allianceId) {
        checkAllianceBlock(n1);
        checkAllianceBlock(n2);
    }

    log(`同盟破棄: ${n1.name}と${n2.name}の同盟関係は解消されました。`, "log-war");
    n1.addHistory(`同盟破棄: ${n2.name}との関係解消`);
    n2.addHistory(`同盟破棄: ${n1.name}との関係解消`);
}

function checkAllianceBlock(n) {
    if (n.allianceId === -1) return;
    const alliance = alliances.find(a => a.id === n.allianceId);
    if (!alliance) {
        n.allianceId = -1;
        return;
    }
    
    // Check if n has any other allies in the same alliance block
    const hasAlliesInBlock = alliance.members.some(mId => mId !== n.id && n.allies.includes(mId));
    
    if (!hasAlliesInBlock) {
        alliance.members = alliance.members.filter(mId => mId !== n.id);
        n.allianceId = -1;
        alliance.updateCentroid();
        alliance.addHistory(`${n.name}が同盟を離脱しました。`);
        log(`同盟離脱: ${n.name}が同盟ブロック「${alliance.name}」を離脱しました。`, "log-info");
        
        if (alliance.members.length <= 1) {
            if (alliance.members.length === 1) {
                const lastMember = nations.find(m => m.id === alliance.members[0]);
                if (lastMember) lastMember.allianceId = -1;
            }
            alliances = alliances.filter(a => a.id !== alliance.id);
            log(`同盟解散: 同盟ブロック「${alliance.name}」は解散しました。`, "log-info");
        }
    }
}

function manageInternationalOrganizations() {
    // 1. Create organizations if they don't exist
    if (organizations.length === 0 && year > 10) {
        const ecoOrg = new InternationalOrganization(orgIdCounter++, "世界貿易機構");
        organizations.push(ecoOrg);
        const sciOrg = new InternationalOrganization(orgIdCounter++, "国際科学評議会");
        organizations.push(sciOrg);
        log("国際社会の進展: 「世界貿易機構」および「国際科学評議会」が設立されました。", "log-peace");
    }

    // 2. Membership management and effects
    organizations.forEach(org => {
        // 国際連合は平和達成を記録するための機関であり、ゲーム上の効果は持たない。
        if (org.name === UNITED_NATIONS_NAME) return;

        nations.forEach(n => {
            if (n.isDead) return;

            const isMember = n.organizationIds.includes(org.id);

            if (!isMember) {
                // Join condition
                let joinChance = 0.001;
                if (org.name === "世界貿易機構" && n.gdp > 500) joinChance = 0.01;
                if (org.name === "国際科学評議会" && n.tech >= 2) joinChance = 0.01;

                if (Math.random() < joinChance) {
                    n.organizationIds.push(org.id);
                    org.members.push(n.id);
                    log(`${n.name}が国際機関「${org.name}」に加盟しました。`, "log-peace");
                }
            } else {
                // Member effects
                if (org.name === "世界貿易機構") {
                    n.gdp *= 1.001; // 0.1% GDP boost
                } else if (org.name === "国際科学評議会") {
                    if (Math.random() < 0.005) {
                        n.industry += 1;
                    }
                }

                // Leave condition (High tension or low stability)
                if (worldTension > 80 && Math.random() < 0.005) {
                    n.organizationIds = n.organizationIds.filter(id => id !== org.id);
                    org.members = org.members.filter(id => id !== n.id);
                    log(`${n.name}が国際機関「${org.name}」から脱退しました。`, "log-war");
                }
            }
        });
    });
}

function establishUnitedNations() {
    if (isUnitedNationsEstablished) return;

    let unitedNations = organizations.find(org => org.name === UNITED_NATIONS_NAME);
    if (!unitedNations) {
        unitedNations = new InternationalOrganization(orgIdCounter++, UNITED_NATIONS_NAME);
        organizations.push(unitedNations);
    }

    const memberNations = nations.filter(n => !n.isDead);
    memberNations.forEach(n => {
        if (!n.organizationIds.includes(unitedNations.id)) n.organizationIds.push(unitedNations.id);
        if (!unitedNations.members.includes(n.id)) unitedNations.members.push(n.id);
    });

    const host = getGreatPowers()[0] || memberNations[0];
    const hostName = host ? host.name : "世界各国";
    log(`【世界平和の達成】${hostName}で国連憲章が調印され、国際連合が結成された。`, "log-peace");
    showEventModal({
        title: "国際連合 結成",
        category: "世界秩序の樹立",
        icon: "🌐",
        description: `過酷な大戦の試練を乗り越え、${hostName}にて国連憲章が調印されました。世界恒久平和の実現を目指す国際連合（UN）が正式に結成されました。`,
        details: `加盟国数: ${memberNations.length}カ国 | 憲章調印国: ${hostName}`,
        themeColor: "#38bdf8",
        themeGlow: "rgba(56, 189, 248, 0.4)",
        themeBg: "rgba(56, 189, 248, 0.12)"
    });
    isUnitedNationsEstablished = true;
}

// 国境の隣接関係キャッシュ。ownerGridを1回走査して全国家ペアの
// 接触辺数と地形構成を作り、年が変わるか地図が汚れるまで再利用する。
// 旧仕様はタイル50個のランダム抽出で、大国ほど接触を見失っていた。
let borderCache = null;
let borderCacheYear = -1;
function getBorderCache() {
    if (borderCache && borderCacheYear === year && !mapDirty) return borderCache;
    const pairs = new Map(); // "minId-maxId" -> {edges, mountain, river}
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = y * width + x;
            const owner = ownerGrid[idx];
            if (owner === -1) continue;
            // 右と下だけ見れば全ての辺を1回ずつ数えられる。
            if (x + 1 < width) addBorderEdge(pairs, owner, ownerGrid[idx + 1], idx + 1);
            if (y + 1 < height) addBorderEdge(pairs, owner, ownerGrid[idx + width], idx + width);
        }
    }
    borderCache = pairs;
    borderCacheYear = year;
    return pairs;
}
function addBorderEdge(pairs, a, b, tileIdx) {
    if (b === -1 || a === b) return;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    let entry = pairs.get(key);
    if (!entry) { entry = { edges: 0, mountain: 0, river: 0 }; pairs.set(key, entry); }
    entry.edges++;
    const type = grid[tileIdx];
    if (type === 2) entry.mountain++;
    else if (type === 3) entry.river++;
}
function getBorderEntry(n1, n2) {
    if (!n1 || !n2 || n1.id === n2.id) return null;
    const key = n1.id < n2.id ? `${n1.id}-${n2.id}` : `${n2.id}-${n1.id}`;
    return getBorderCache().get(key) || null;
}
function isNeighbor(n1, n2) {
    const entry = getBorderEntry(n1, n2);
    return !!entry && entry.edges > 0;
}

/**
 * 境界線の地形構成を取得
 */
function getBoundaryComposition(n1, n2) {
    const entry = getBorderEntry(n1, n2);
    if (!entry) return { mountain: 0, river: 0, total: 0 };
    return { mountain: entry.mountain, river: entry.river, total: entry.edges };
}

function getWarDuration(n1, n2) {
    const startedAt = Math.min(
        n1.warStartedAt?.[n2.id] ?? year,
        n2.warStartedAt?.[n1.id] ?? year
    );
    return Math.max(0, year - startedAt);
}

// 国家AI用の戦略評価。ランダムに相手を選ぶのではなく、
// 「脅威」「国境問題」「戦争の勝ち目」「外交上の価値」をまとめて判断する。
function getNationPowerScore(nation) {
    if (!nation || nation.isDead) return 0;
    return Math.max(1, nation.getMilitaryPower() * 2 + nation.gdp * 0.12 + nation.pop * 0.01 + nation.tiles.length * 8);
}

// 講和後の停戦期間。旧セーブには truces が無いため、欠けていても壊れないよう読む。
// 条件が重い講和ほど停戦は長く、関係値の下限も型ごとに決める。
const TRUCE_YEARS = 5;
const PEACE_TERMS = {
    WHITE_PEACE:   { truceYears: 5,  relationFloor: -30 },
    ISLAND_EXPEL:  { truceYears: 5,  relationFloor: -40 },
    PARTIAL_PEACE: { truceYears: 10, relationFloor: -45 },
    ANNEX_BORDER:  { truceYears: 10, relationFloor: -55 },
    PUPPET:        { truceYears: 15, relationFloor: 100 },
    DEFAULT:       { truceYears: 5,  relationFloor: -30 }
};
function peaceTermsFor(type) {
    return PEACE_TERMS[type] || PEACE_TERMS.DEFAULT;
}
function applyPeaceRelations(n1, n2, type) {
    const floor = peaceTermsFor(type).relationFloor;
    if (floor >= 100) return; // 傀儡化は関係100固定の処理側で扱う
    n1.relations[n2.id] = Math.max(n1.relations[n2.id] ?? 0, floor);
    n2.relations[n1.id] = Math.max(n2.relations[n1.id] ?? 0, floor);
}
function getTruceUntil(n1, n2) {
    return Math.max(n1?.truces?.[n2?.id] ?? 0, n2?.truces?.[n1?.id] ?? 0);
}
function isInTruce(n1, n2) {
    return !!n1 && !!n2 && getTruceUntil(n1, n2) > year;
}
function recordTruce(n1, n2, years = TRUCE_YEARS) {
    if (!n1 || !n2) return;
    n1.truces ??= {};
    n2.truces ??= {};
    const until = year + years;
    n1.truces[n2.id] = Math.max(n1.truces[n2.id] ?? 0, until);
    n2.truces[n1.id] = Math.max(n2.truces[n1.id] ?? 0, until);
    if (n1.warGoalPuppet) delete n1.warGoalPuppet[n2.id];
    if (n2.warGoalPuppet) delete n2.warGoalPuppet[n1.id];
}

// 相手国＋その同盟国（同盟ブロック含む）の合計国力。
function getCoalitionPowerScore(nation) {
    if (!nation || nation.isDead) return 0;
    const ids = new Set([nation.id, ...(nation.allies || [])]);
    if (nation.allianceId !== -1) {
        nations.forEach(other => {
            if (!other.isDead && other.allianceId === nation.allianceId) ids.add(other.id);
        });
    }
    let total = 0;
    ids.forEach(id => {
        const member = nations.find(other => other.id === id);
        if (member && !member.isDead) total += getNationPowerScore(member);
    });
    return total;
}

// 弱小国が圧倒的な相手に自滅宣戦しないための国力ガード。
// 関係が最悪（-90未満）か本土防衛のときだけ例外にする。
function isPowerGuardBlocked(attacker, target, relation, isHomeDefense = false) {
    if (isHomeDefense || relation < -90) return false;
    return getCoalitionPowerScore(target) > getNationPowerScore(attacker) * 2.5;
}

// 関係値の平均回帰と、同盟・共通の敵による微増。
// 隣接＋宗教不一致で下がり続ける一方向ドリフトを止める。
function applyYearlyRelationDrift(nation) {
    if (!nation.relations) nation.relations = {};
    Object.keys(nation.relations).forEach(idKey => {
        const otherId = Number(idKey);
        let value = nation.relations[idKey] ?? 0;
        value += -value * 0.02;
        if ((nation.allies || []).includes(otherId)) {
            value += 1;
            // 同盟の内部摩擦: ブロックが大きいほど、戦争負担が偏るほど関係が削れる。
            if (nation.allianceId !== -1) {
                const block = alliances.find(a => a.id === nation.allianceId);
                const blockSize = block ? block.members.length : 0;
                if (blockSize >= 6) value -= (blockSize - 5) * 0.38;
            }
            const otherNation = nations.find(o => o.id === otherId);
            if (otherNation) {
                if (nation.atWarWith.length > 0 && otherNation.atWarWith.length === 0) value -= 0.8;
                if (nation.atWarWith.length === 0 && otherNation.atWarWith.length > 0) value -= 0.3;
            }
        }
        const other = nations.find(otherNation => otherNation.id === otherId);
        if (other && !other.isDead) {
            // 宗教・体制の近さは毎年少しずつ関係を押し上げる。
            // 平均回帰（2%/年）と釣り合う水準は同宗教＋同体制で約+50、
            // どちらも違う相手では0付近となり、同盟候補が自然に絞られる。
            if (nation.religion && nation.religion === other.religion) value += 0.6;
            if (nation.sysBroad && nation.sysBroad === other.sysBroad) value += 0.4;
            if (nation.atWarWith.length > 0 && getSharedEnemy(nation, other)) value += 1;
        }
        nation.relations[idKey] = clamp(value, -100, 100);
    });
    // 宗主国との関係は100固定を維持する。
    if (nation.isPuppet && nation.masterId !== -1) nation.relations[nation.masterId] = 100;
}

// 「領土的に明らかに邪魔」な相手かどうかの判定。
// 相手領土を最大400タイルまで等間隔サンプリングし、以下いずれかを満たせば邪魔とみなす。
//  A 包囲型: 相手タイルの35%以上が自国領土に隣接している
//  B 国境支配型: 相手の外国国境辺の60%以上が自国との国境である
//  C 食い込み型: 自国との接触点が相手領土の幅または高さの60%以上に広がり、
//    かつ相手タイルの20%以上が自国に隣接している（自国領土へ深く食い込む／
//    自国の領土塊同士を隔てる形）
// 全タイル走査はせず、対象は外交で選んだ1国だけなので性能影響は小さい。
function getTerritorialObstruction(nation, target) {
    if (!nation || !target || target.tiles.length === 0 || nation.tiles.length === 0) return null;
    const stride = Math.max(1, Math.floor(target.tiles.length / 400));
    let sampled = 0;
    let adjacentTiles = 0;
    let borderEdgesToNation = 0;
    let foreignBorderEdges = 0;
    let minTargetX = Infinity, maxTargetX = -Infinity, minTargetY = Infinity, maxTargetY = -Infinity;
    let minContactX = Infinity, maxContactX = -Infinity, minContactY = Infinity, maxContactY = -Infinity;
    for (let i = 0; i < target.tiles.length; i += stride) {
        const tile = target.tiles[i];
        const x = tile % width;
        const y = Math.floor(tile / width);
        sampled++;
        minTargetX = Math.min(minTargetX, x); maxTargetX = Math.max(maxTargetX, x);
        minTargetY = Math.min(minTargetY, y); maxTargetY = Math.max(maxTargetY, y);
        let touchesNation = false;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) return;
            const owner = ownerGrid[ny * width + nx];
            if (owner === nation.id) {
                touchesNation = true;
                borderEdgesToNation++;
                foreignBorderEdges++;
            } else if (owner !== -1 && owner !== target.id) {
                foreignBorderEdges++;
            }
        });
        if (touchesNation) {
            adjacentTiles++;
            minContactX = Math.min(minContactX, x); maxContactX = Math.max(maxContactX, x);
            minContactY = Math.min(minContactY, y); maxContactY = Math.max(maxContactY, y);
        }
    }
    if (sampled === 0 || adjacentTiles === 0) return null;
    const adjacentRatio = adjacentTiles / sampled;
    const borderShare = foreignBorderEdges > 0 ? borderEdgesToNation / foreignBorderEdges : 0;
    const targetWidth = Math.max(1, maxTargetX - minTargetX + 1);
    const targetHeight = Math.max(1, maxTargetY - minTargetY + 1);
    const contactSpanRatio = Math.max(
        (maxContactX - minContactX + 1) / targetWidth,
        (maxContactY - minContactY + 1) / targetHeight
    );
    const encircled = adjacentRatio >= 0.35;
    const borderDominated = borderShare >= 0.6 && adjacentRatio >= 0.15;
    const wedge = contactSpanRatio >= 0.6 && adjacentRatio >= 0.2;
    if (!encircled && !borderDominated && !wedge) return null;
    return { adjacentRatio, borderShare, contactSpanRatio, encircled, borderDominated, wedge };
}

// 外交圧力で傀儡化を受け入れた場合の処理。戦争で負けた場合と違い領土は保たれる。
function acceptPuppetDemand(master, target) {
    [...(target.allies || [])].forEach(allyId => {
        const ally = nations.find(other => other.id === allyId);
        if (ally) breakAlliance(target, ally);
    });
    if (target.allianceId !== -1) {
        const alliance = alliances.find(a => a.id === target.allianceId);
        if (alliance) alliance.members = alliance.members.filter(id => id !== target.id);
        target.allianceId = -1;
    }
    target.isPuppet = true;
    target.masterId = master.id;
    target.puppetSince = year;
    target.puppetAutonomy = 15;
    target.puppetDiscontent = 35;
    target.updateName();
    master.relations[target.id] = 100;
    target.relations[master.id] = 100;
    if (master.puppetDemandAt) delete master.puppetDemandAt[target.id];
    log(`外交圧力: ${target.name}は${master.name}の要求を受け入れ、傀儡国となりました。`, "log-peace");
    master.addHistory(`外交圧力: ${target.name}を傀儡化`);
    target.addHistory(`外交圧力: ${master.name}の傀儡国となる`);
    mapDirty = true;
}

function getSharedEnemy(n1, n2) {
    return n1.atWarWith.some(enemyId => n2.atWarWith.includes(enemyId));
}

// 同盟維持: 関係が大きく崩れた同盟だけを解消する。
// 旧仕様は外交対象に選ばれた同盟国との関係が0未満で即破棄だったが、
// 対象選択は同ブロックを避けるため判定自体がほぼ走らず、逆に国境事件
// 1回で壊れることもあった。毎年全同盟国を見て、共通の敵がいる間は
// よほど悪化しない限り維持する。
// 同盟ブロックの腐敗修正。滅亡国・傀儡化した国を毎年メンバーから除去し、
// 盟主が滅亡・離脱していたら最大国力のメンバーへ継承する。
// メンバーが1国以下になったブロックは解散する。
function cleanupAlliances() {
    for (let i = alliances.length - 1; i >= 0; i--) {
        const alliance = alliances[i];
        alliance.members = alliance.members.filter(memberId => {
            const member = nations.find(n => n.id === memberId);
            if (!member || member.isDead || member.isPuppet || member.allianceId !== alliance.id) {
                if (member && member.allianceId === alliance.id) member.allianceId = -1;
                return false;
            }
            return true;
        });
        if (alliance.members.length <= 1) {
            alliance.members.forEach(memberId => {
                const member = nations.find(n => n.id === memberId);
                if (member) member.allianceId = -1;
            });
            alliances.splice(i, 1);
            continue;
        }
        if (!alliance.members.includes(alliance.leaderId)) {
            const successor = alliance.members
                .map(id => nations.find(n => n.id === id))
                .filter(Boolean)
                .sort((a, b) => getNationPowerScore(b) - getNationPowerScore(a))[0];
            if (successor) {
                alliance.leaderId = successor.id;
                alliance.addHistory(`盟主継承: ${successor.name}が盟主となりました。`);
                log(`同盟「${alliance.name}」の盟主は${successor.name}へ継承されました。`, "log-info");
            }
        }
        // allies リスト側の滅亡国も掃除する。
        alliance.members.forEach(memberId => {
            const member = nations.find(n => n.id === memberId);
            if (member) {
                member.allies = member.allies.filter(allyId => {
                    const ally = nations.find(n => n.id === allyId);
                    return ally && !ally.isDead;
                });
            }
        });
    }
}

// 同盟ブロックからの離脱。alliesリストとメンバー両方から外れる。
function leaveAllianceBlock(nation, reason = '') {
    if (!nation || nation.allianceId === -1) return;
    const alliance = alliances.find(a => a.id === nation.allianceId);
    if (alliance) {
        alliance.members = alliance.members.filter(id => id !== nation.id);
        alliance.members.forEach(memberId => {
            const member = nations.find(m => m.id === memberId);
            if (member) member.allies = member.allies.filter(id => id !== nation.id);
        });
        alliance.addHistory(`${nation.name}が同盟を離脱しました。`);
        log(`同盟離脱: ${nation.name}が「${alliance.name}」を離脱しました。${reason}`, "log-info");
        nation.addHistory(`同盟離脱: 「${alliance.name}」から離脱`);
    }
    nation.allies = nation.allies.filter(allyId => {
        const ally = nations.find(m => m.id === allyId);
        return ally && ally.allianceId !== nation.allianceId;
    });
    nation.allianceId = -1;
    cleanupAlliances();
}

// 同盟結成判定用の年次スナップショット。
// 旧仕様は tryFormAlliance が全国について毎年呼ばれ、そのたびに
// 同盟国力合計・支配的ブロック・候補ごとの第三勢力脅威（全国再走査）を
// 計算し直していたため、国家数に対して三重ループになっていた。
// 国力・同盟国力・支配的ブロックはその年の最初の同盟判定時点で
// 1回だけ事前計算し、脅威は国力降順リストの上位から除外条件に
// 当たらない最初の1件を見るだけで求める。
// 年の途中で同盟が結成・解消されたり国力が変わっても、脅威評価は
// スナップショット時点の値で判定する（外交フェーズ開始時点の割り切り）。
// 結成可否そのもの（同盟国・交戦・所属ブロック等の資格チェック）は
// 従来通り最新の状態で判定するため、無効な同盟が結ばれることはない。
// 結成のたびに無効化する案は、同盟変更箇所が国際機構など多岐に
// 散らばっていて漏れの危険があるため採らなかった。
// ロード・初期化・世界生成では allianceSnapshot = null で捨てる。
function getAllianceSnapshot() {
    if (allianceSnapshot && allianceSnapshot.year === year
            && allianceSnapshot.nationsRef === nations
            && allianceSnapshot.alliancesRef === alliances) {
        return allianceSnapshot;
    }
    const powerById = new Map();
    const nationById = new Map();
    let totalTiles = 0;
    nations.forEach(n => {
        nationById.set(n.id, n);
        if (!n.isDead) {
            powerById.set(n.id, getNationPowerScore(n));
            totalTiles += n.tiles.length;
        }
    });
    const sortedPowers = [...powerById.entries()]
        .map(([id, power]) => ({
            nation: nationById.get(id),
            id,
            power,
            allianceId: nationById.get(id).allianceId
        }))
        .sort((a, b) => b.power - a.power);
    const alliancePower = new Map();
    const allianceMembers = new Map();
    const allianceSize = new Map();
    let dominant = null;
    alliances.forEach(alliance => {
        let power = 0;
        let tiles = 0;
        const members = [];
        alliance.members.forEach(memberId => {
            const member = nationById.get(memberId);
            if (member && !member.isDead) {
                members.push(member);
                power += powerById.get(memberId) ?? 0;
                tiles += member.tiles.length;
            }
        });
        alliancePower.set(alliance.id, power);
        allianceMembers.set(alliance.id, members);
        allianceSize.set(alliance.id, alliance.members.length);
        // 支配的ブロック（領土比率最大の同盟）。対覇権バランシングの名指し対象。
        if (totalTiles > 0 && members.length >= 2) {
            const ratio = tiles / totalTiles;
            if (!dominant || ratio > dominant.ratio) {
                dominant = { alliance, members, tiles, power, ratio };
            }
        }
    });
    const sortedAlliancePowers = [...alliancePower.entries()]
        .map(([allianceId, power]) => ({ allianceId, power }))
        .sort((a, b) => b.power - a.power);
    allianceSnapshot = {
        year,
        nationsRef: nations,
        alliancesRef: alliances,
        powerById,
        nationById,
        sortedPowers,
        alliancePower,
        sortedAlliancePowers,
        allianceMembers,
        allianceSize,
        dominant
    };
    return allianceSnapshot;
}

// 支配的ブロック（領土比率最大の同盟）。年次スナップショットの値を返す。
function getDominantBloc() {
    return getAllianceSnapshot().dominant;
}

function maintainAlliances(nation) {
    if (!nation || nation.isDead || nation.isPuppet) return;
    [...(nation.allies || [])].forEach(allyId => {
        const ally = nations.find(other => other.id === allyId);
        if (!ally || ally.isDead) return;
        if (nation.atWarWith.includes(ally.id)) {
            breakAlliance(nation, ally);
            return;
        }
        const relation = ((nation.relations[ally.id] ?? 0) + (ally.relations[nation.id] ?? 0)) / 2;
        const limit = getSharedEnemy(nation, ally) ? -50 : -30;
        if (relation < limit && Math.random() < 0.35) breakAlliance(nation, ally);
        // 巨大ブロックからの離脱・分裂: 関係が冷え、共通の敵もいなければ抜ける。
        if (nation.allianceId !== -1 && nation.allianceId === ally.allianceId) {
            const block = alliances.find(a => a.id === nation.allianceId);
            if (block && block.members.length >= 8 && relation < 0
                && !getSharedEnemy(nation, ally) && Math.random() < 0.06) {
                leaveAllianceBlock(nation, '（ブロック内の摩擦）');
            }
        }
    });
}

// 同盟結成の専用判定。外交対象（年1国・交戦相手最優先）とは独立に、
// 毎年いちばん組みやすい相手を1国選んで判定する。
// 関係値の閾値は固定ではなく、共通の敵・第三勢力への脅威（勢力均衡）・
// 宗教/体制の近さ・技術時代で下がり、停戦中や孤立主義では上がる。
function tryFormAlliance(nation) {
    if (!nation || nation.isDead || nation.isPuppet) return;
    // 国力・同盟国力・支配的ブロックは年次スナップショットから取る。
    // スナップショット後に生まれた国だけ、その場で国力を計算する。
    const snapshot = getAllianceSnapshot();
    const powerOf = (target) => snapshot.powerById.get(target.id)
        ?? getNationPowerScore(target);
    const ownPower = powerOf(nation);
    const coalitionIds = new Set([nation.id, ...(nation.allies || [])]);
    (snapshot.allianceMembers.get(nation.allianceId) || [])
        .forEach(member => coalitionIds.add(member.id));
    let ownCoalition = 0;
    coalitionIds.forEach(id => {
        const member = snapshot.nationById.get(id)
            || nations.find(other => other.id === id);
        if (member && !member.isDead) ownCoalition += powerOf(member);
    });
    const allianceSizeOf = (allianceId) => snapshot.allianceSize.get(allianceId)
        ?? (alliances.find(a => a.id === allianceId)?.members.length ?? 1);
    const ownAllianceSize = nation.allianceId !== -1
        ? allianceSizeOf(nation.allianceId) : 0;

    let best = null;
    let bestScore = -Infinity;
    let bestChance = 0;
    let bestAntiHegemon = false;
    // 対覇権バランシング: 領土比率30%超の支配的ブロックを脅威として名指しする。
    const dominant = snapshot.dominant;
    const antiHegemonActive = dominant && dominant.ratio >= 0.3
        && nation.allianceId !== dominant.alliance.id;

    nations.forEach(candidate => {
        if (!candidate || candidate.isDead || candidate.id === nation.id || candidate.isPuppet) return;
        if (nation.allies.includes(candidate.id)) return;
        if (nation.atWarWith.includes(candidate.id)) return;
        // 別ブロック同士は結ばない（加入は片方が未加入のときだけ）。
        if (nation.allianceId !== -1 && candidate.allianceId !== -1) return;
        // 相手が自国の同盟国と交戦中（その逆も）なら組めない。
        if (candidate.atWarWith.some(id => nation.allies.includes(id))) return;
        if (nation.atWarWith.some(id => candidate.allies.includes(id))) return;

        const relation = ((nation.relations[candidate.id] ?? 0)
            + (candidate.relations[nation.id] ?? 0)) / 2;
        const sharedEnemy = getSharedEnemy(nation, candidate);
        const sameReligion = !!nation.religion && nation.religion === candidate.religion;
        const sameSystem = !!nation.sysBroad && nation.sysBroad === candidate.sysBroad;
        const candidatePower = powerOf(candidate);

        // 第三勢力の脅威: 自分・候補以外の最大の単独国／同盟ブロック国力。
        // 国力降順リストなので、除外条件に当たらない最初の1件が最大値。
        let threat = 0;
        for (const entry of snapshot.sortedPowers) {
            if (entry.id === nation.id || entry.id === candidate.id) continue;
            if (entry.nation.isDead) continue;
            if (nation.allies.includes(entry.id)
                || candidate.allies.includes(entry.id)) continue;
            if (entry.allianceId !== -1
                && (entry.allianceId === nation.allianceId
                    || entry.allianceId === candidate.allianceId)) continue;
            threat = entry.power;
            break;
        }
        for (const entry of snapshot.sortedAlliancePowers) {
            if (entry.power <= threat) break;
            if (entry.allianceId === nation.allianceId
                || entry.allianceId === candidate.allianceId) continue;
            threat = entry.power;
            break;
        }
        const threatRatio = threat / Math.max(1, ownCoalition);

        // 関係値の閾値。外交的ドクトリンは低く、好戦的・大帝国は高い。
        let threshold = nation.aiDoctrine === 'DIPLOMATIC' ? 38
            : (nation.aiDoctrine === 'AGGRESSIVE' ? 52 : 45);
        if (sharedEnemy) threshold -= 25;
        if (threatRatio > 1.5) threshold -= 15;
        else if (threatRatio > 1) threshold -= 8;
        if (sameReligion) threshold -= 8;
        if (sameSystem) threshold -= 8;
        const maxTech = Math.max(nation.tech || 0, candidate.tech || 0);
        if (maxTech >= 3) threshold -= 8;
        else if (maxTech >= 2) threshold -= 4;
        const antiHegemon = antiHegemonActive && candidate.allianceId !== dominant.alliance.id;
        if (antiHegemon) threshold -= 20;
        // 性格: 商業・改革志向は同盟に積極的、拡張志向は慎重。
        threshold -= personalityOf(nation).commerce * 6 + personalityOf(nation).reform * 4;
        threshold += personalityOf(nation).expansion * 5;
        if (isInTruce(nation, candidate)) threshold += 20;
        if (nation.isGrandEmpire || candidate.isGrandEmpire) threshold += 15;
        const isolationist = isIsolationistNation(nation) || isIsolationistNation(candidate);
        if (isolationist) threshold += 20;
        threshold = Math.max(-15, threshold);
        if (relation <= threshold) return;

        // 結成確率。閾値を超えた分・共通の敵・脅威で上がる。
        let chance = nation.aiDoctrine === 'DIPLOMATIC' ? 0.05
            : (nation.aiDoctrine === 'AGGRESSIVE' ? 0.02 : 0.03);
        chance += Math.min(0.10, (relation - threshold) * 0.003);
        if (sharedEnemy) chance += 0.16;
        if (threatRatio > 1.5) chance += 0.08;
        else if (threatRatio > 1) chance += 0.04;
        if (sameReligion) chance += 0.02;
        if (sameSystem) chance += 0.02;
        // 格上相手には安全保障として積極的に求めるが、圧倒的格上への
        // 吸収同盟は共通の敵がない限り避ける。
        if (candidatePower > ownPower * 1.25 && candidatePower <= ownPower * 3) chance += 0.04;
        if (candidatePower > ownPower * 3 && !sharedEnemy) chance *= 0.5;
        if (nation.isGrandEmpire || candidate.isGrandEmpire) chance *= 0.5;
        if (isolationist) chance *= sharedEnemy ? 0.7 : 0.3;

        // 既存ブロックへの加入は新規結成より少し易しいが、巨大ブロックが
        // 全国を吸い込むのを防ぐため規模が大きいほど確率を落とす。
        const joiningSize = Math.max(ownAllianceSize,
            candidate.allianceId !== -1
                ? allianceSizeOf(candidate.allianceId) : 0);
        if (antiHegemon) chance += 0.10;
        if (joiningSize > 0) chance += 0.03;
        if (joiningSize >= 12) chance *= 0.15;
        else if (joiningSize >= 8) chance *= 0.35;
        chance = Math.min(0.45, chance);

        // 候補の優先度: 関係・共通の敵・近さ・脅威への対抗。
        let score = relation + (sharedEnemy ? 35 : 0)
            + (sameReligion ? 12 : 0) + (sameSystem ? 10 : 0)
            + Math.min(25, Math.max(0, threatRatio - 1) * 20)
            + chance * 60 + Math.random() * 8;
        if (nation.centroid && candidate.centroid && width > 0) {
            const dx = nation.centroid.x - candidate.centroid.x;
            const dy = nation.centroid.y - candidate.centroid.y;
            score += Math.max(0, 15 - Math.hypot(dx, dy) / width * 30);
        }
        const powerRatio = candidatePower / Math.max(1, ownPower);
        if (powerRatio > 4 || powerRatio < 0.25) score -= 10;

        if (antiHegemon) score += 30;
        if (score > bestScore) {
            bestScore = score;
            best = candidate;
            bestChance = chance;
            bestAntiHegemon = antiHegemon;
        }
    });

    if (best && Math.random() < bestChance) {
        formAlliance(nation, best);
        if (bestAntiHegemon && dominant) {
            log(`対覇権: ${nation.name}と${best.name}は支配的ブロック「${dominant.alliance.name}」に対抗するため結束しました。`, "log-peace");
            nation.addHistory(`対覇権: 「${dominant.alliance.name}」への対抗同盟`);
            best.addHistory(`対覇権: 「${dominant.alliance.name}」への対抗同盟`);
        }
    }
}


// 戦争スコア。n から見た戦況を -100..100 で表す。
// 国力比・戦争貢献の差・開戦時からの領土増減・安定度差・首都への接近・
// 戦争期間（長期化は優勢側の得点を削る）で決める。
function getWarScore(n, enemy) {
    if (!n || !enemy) return 0;
    const powerRatio = getPeacePowerScore(n) / Math.max(1, getPeacePowerScore(enemy));
    let score = clamp(Math.log2(Math.max(0.05, powerRatio)) * 26, -55, 55);
    const contribDiff = getWarContribution(n, enemy) - getWarContribution(enemy, n);
    score += clamp(contribDiff * 0.6, -20, 20);
    const startTiles = n.warStartTiles?.[enemy.id];
    if (Number.isFinite(startTiles) && startTiles > 0) {
        score += clamp((n.tiles.length - startTiles) / startTiles * 90, -25, 25);
    }
    const enemyStart = enemy.warStartTiles?.[n.id];
    if (Number.isFinite(enemyStart) && enemyStart > 0) {
        score += clamp((enemyStart - enemy.tiles.length) / enemyStart * 90, -25, 25);
    }
    score += clamp((n.stability - enemy.stability) * 0.18, -12, 12);
    // 首都接近: 敵首都の周囲に自国領があれば圧迫できている。
    const enemyCapital = enemy.cities[0]?.tileIdx;
    if (Number.isInteger(enemyCapital)) {
        const cx = enemyCapital % width, cy = Math.floor(enemyCapital / width);
        let pressure = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const nx = cx + dx, ny = cy + dy;
            if (nx >= 0 && nx < width && ny >= 0 && ny < height
                && ownerGrid[ny * width + nx] === n.id) pressure++;
        }
        score += Math.min(15, pressure * 2);
    }
    const duration = getWarDuration(n, enemy);
    if (score > 0) score -= Math.min(18, Math.max(0, duration - 6) * 1.2);
    return clamp(score, -100, 100);
}

// 和平判定。外交対象の選択や早期return（防衛国家・経済大国・民主国同士）に
// 依存せず、交戦ペア全件を毎年判定する。旧仕様では弱国→富裕国や
// 民主国同士の戦争が片側から永久に講和判定されなかった。
function evaluatePeacePair(n, target) {
    if (!n || !target || n.isDead || target.isDead) return;
    if (!n.atWarWith.includes(target.id)) return;
    const isMegaNations = activeScenario === 'MEGA_NATIONS';
        n.aiWarWeariness = Math.min(100, (n.aiWarWeariness || 0) + 1.5);
        target.aiWarWeariness = Math.min(100, (target.aiWarWeariness || 0) + 1.5);
        if (isDefensiveNation(n) && n.isolationWarTargets && n.isolationWarTargets[target.id] && !hasForeignTerritoryOnHomeIsland(n, target)) {
            concludePeace(n, target, 'ISLAND_EXPEL');
            delete n.isolationWarTargets[target.id];
            if (target.isolationWarTargets) delete target.isolationWarTargets[n.id];
            return;
        }
        let peaceChance = (activeScenario === 'MEGA_NATIONS') ? 0.03 : 0.005; // 基礎和平確率 (大規模国家モードでは講和しやすくする)
        const warDuration = getWarDuration(n, target);
        if (isMegaNations) {
            // 大国同士の戦争は短期間で国家の存亡を決めず、長期化するほど厭戦から交渉へ向かう。
            if (warDuration >= 6) peaceChance += 0.04;
            if (warDuration >= 12) peaceChance += 0.08;
            if (n.stability < 45 || target.stability < 45) peaceChance += 0.06;
        }
        if (n.relations[target.id] > -20) peaceChance += 0.02;
            // 戦争スコア: 劣勢側は降伏しやすく、優勢側は目的達成で早期終戦する。
            const warScore = getWarScore(n, target);
            const absScore = Math.abs(warScore);
            if (absScore >= 45) peaceChance += 0.07;
            if (absScore >= 65) peaceChance += 0.10;
            if (warDuration >= 3 && absScore >= 35) peaceChance += 0.03;
        peaceChance += (n.aiWarWeariness + target.aiWarWeariness) / 1800;
        if (n.stability < 50 || target.stability < 50) peaceChance += 0.03;
    
        // 地形による和平確率の上昇 (山や川が境界だと膠着しやすい)
        const comp = getBoundaryComposition(n, target);
        let roughTerrainRatio = 0;
        if (comp.total > 0) {
            roughTerrainRatio = (comp.mountain + comp.river) / comp.total;
            if (roughTerrainRatio > 0.4) {
                peaceChance += 0.05; // 境界の40%以上が険しい地形で和平しやすくなる
            }
        }

        // 開戦直後の超早期講和を抑える: 戦争期間が短いうちは和平確率を
        // 大きく割り引き、6年かけて本来の確率に戻す (完全にはゼロにしない)
        const durationFactor = Math.max(0.05, Math.min(1, warDuration / 6));
        peaceChance *= durationFactor;

        if (Math.random() < peaceChance) {
            // 終戦形式は、和平を提案した側ではなく戦争全体の国力差で決める。
            // これにより弱体化した側の判定順で、圧勝側が白紙講和することを防ぐ。
            const { ratio } = getPeacePowerRatio(n, target);

            if (activeScenario === 'MEGA_NATIONS') {
                // 大規模国家モードでは、お互い最後まで殲滅しあう絶滅戦争を少なくし、一部割譲や一部の傀儡化などで終戦しやすくする
                const loser = getPeacePowerRatio(n, target).weaker;
                const rMax = ratio;
            
                const type = rMax > 3.0
                    ? (warDuration >= 24 && loser.stability < 20 && loser.cities.length >= 2
                        ? 'PUPPET' : (Math.random() < 0.55 ? 'ANNEX_BORDER' : 'PARTIAL_PEACE'))
                    : choosePeaceTypeByPower(n, target, warDuration, roughTerrainRatio);
                concludePeace(n, target, type);
            } else if (absScore >= 68) {
                    // 決定的優勢: 優勢側が条件を決める。
                    const winnerSide = warScore > 0 ? n : target;
                    const loserSide = warScore > 0 ? target : n;
                    const type = (loserSide.stability < 40 || loserSide.cities.length <= 2)
                        && winnerSide.warGoalPuppet?.[loserSide.id] !== undefined
                        ? 'PUPPET' : 'ANNEX_BORDER';
                    concludePeace(winnerSide, loserSide, type);
                } else if (absScore >= 48) {
                    concludePeace(n, target, Math.random() < 0.6 ? 'ANNEX_BORDER' : 'PARTIAL_PEACE');
                } else {
                    concludePeace(n, target, choosePeaceTypeByPower(n, target, warDuration, roughTerrainRatio));
                }
        }
}


// 傀儡圧力スロット。通常外交の対象選択とは独立に、領土的に邪魔な格下国を
// 毎年走査して最も圧力をかけやすい相手に判定する。要求タイマーは
// 対象に選ばれなくても自動で進む（屈服判定・開戦判定）。
function evaluatePuppetPressure(nation) {
    if (!nation || nation.isDead || nation.isPuppet) return;
    const candidates = nations.filter(target =>
        target && !target.isDead && target.id !== nation.id && !target.isPuppet
        && !nation.atWarWith.includes(target.id)
        && !nation.allies.includes(target.id)
        && !(nation.allianceId !== -1 && nation.allianceId === target.allianceId)
        && target.tiles.length < nation.tiles.length
        && getNationPowerScore(target) <= getNationPowerScore(nation) * 0.6
        && getCoalitionPowerScore(target) <= getNationPowerScore(nation) * 1.2
        && isNeighbor(nation, target));
    // 要求済みの相手を最優先し、次に弱い相手から見る。
    candidates.sort((a, b) => {
        const aDemanded = nation.puppetDemandAt?.[a.id] !== undefined ? 0 : 1;
        const bDemanded = nation.puppetDemandAt?.[b.id] !== undefined ? 0 : 1;
        return aDemanded - bDemanded
            || getNationPowerScore(a) - getNationPowerScore(b);
    });
    for (const target of candidates) {
        if (!getTerritorialObstruction(nation, target)
            && nation.puppetDemandAt?.[target.id] === undefined) continue;
    // 領土的に明らかに邪魔な格下国への圧力。
    // まず傀儡化を要求し、数年応じなければ傀儡化を戦争目的に開戦する。
    // 格上・同盟国・他国の傀儡国には仕掛けず、停戦中は戦争に発展させない。
    if (!nation.isPuppet && !target.isPuppet && !nation.atWarWith.includes(target.id)
        && !nation.allies.includes(target.id)
        && !(nation.allianceId !== -1 && nation.allianceId === target.allianceId)
        && !isDefensiveNation(nation) && nation.stability > 40
        && !(nation.sysBroad === '民主主義' && target.sysBroad === '民主主義' && nation.relations[target.id] > -80)
        && target.tiles.length < nation.tiles.length
        && getNationPowerScore(target) <= getNationPowerScore(nation) * 0.6
        && getCoalitionPowerScore(target) <= getNationPowerScore(nation) * 1.2
        && getTerritorialObstruction(nation, target)) {
        nation.puppetDemandAt ??= {};
        const demandedAt = nation.puppetDemandAt[target.id];
        if (demandedAt === undefined || year - demandedAt > 10) {
            const demandChance = (nation.aiDoctrine === 'AGGRESSIVE' || nation.isGrandEmpire ? 0.4
                : (nation.aiDoctrine === 'DIPLOMATIC' ? 0.08 : 0.25))
                * clamp(1 + personalityOf(nation).expansion * 0.7, 0.3, 1.8);
            if (Math.random() < demandChance) {
                nation.puppetDemandAt[target.id] = year;
                nation.relations[target.id] = clamp((nation.relations[target.id] ?? 0) - 15, -100, 100);
                target.relations[nation.id] = clamp((target.relations[nation.id] ?? 0) - 15, -100, 100);
                log(`外交圧力: ${nation.name}は領土の接続を妨げる${target.name}に傀儡化を要求しました。`, "log-war");
                nation.addHistory(`外交圧力: ${target.name}へ傀儡化を要求`);
                target.addHistory(`外交圧力: ${nation.name}から傀儡化を要求される`);
            }
        } else if (year - demandedAt >= 3) {
            // 圧倒的格差で不安定な国は、戦争前に屈服することがある（領土は保たれる）。
            const powerRatio = getNationPowerScore(target) / Math.max(1, getNationPowerScore(nation));
            const submitChance = powerRatio <= 0.35 && target.stability < 60 ? 0.15 : 0;
            if (Math.random() < submitChance) {
                acceptPuppetDemand(nation, target);
                return;
            }
            const warChance = nation.aiDoctrine === 'AGGRESSIVE' || nation.isGrandEmpire ? 0.45 : 0.3;
            if (!isInTruce(nation, target) && shouldOpenAnotherWar(nation, target) && Math.random() < warChance) {
                nation.warGoalPuppet ??= {};
                nation.warGoalPuppet[target.id] = year;
                log(`外交圧力: 要求に応じない${target.name}に対し、${nation.name}は傀儡化を目的に開戦しました！`, "log-war");
                declareWar(nation, target);
            }
        }
    }


        return; // 年1件まで
    }
}

function chooseNationAITarget(nation) {
    const candidates = nations.filter(other => {
        if (!other || other.isDead || other.id === nation.id) return false;
        if (nation.isPuppet && nation.masterId === other.id) return false;
        if (other.isPuppet && other.masterId === nation.id) return false;
        return true;
    });
    if (candidates.length === 0) return null;

    // 外交スロット分離: 和平は evaluatePeacePair が全ペア判定するため、
    // 通常外交の対象からは交戦相手を外し、戦時でも他国と交渉できるようにする。
    const peaceCandidates = candidates.filter(other => !nation.atWarWith.includes(other.id));
    const pool = peaceCandidates.length > 0 ? peaceCandidates : candidates;

    const myPower = getNationPowerScore(nation);
    const doctrine = nation.aiDoctrine || 'BALANCED';
    let best = null;
    let bestScore = -Infinity;

    pool.forEach(other => {
        const relation = nation.relations[other.id] ?? 0;
        const border = isNeighbor(nation, other);
        const navalReach = nation.tech >= 3 && nation.ships >= 20 && nation.isCoastal() && other.isCoastal();
        const sharedEnemy = getSharedEnemy(nation, other);
        const relativeThreat = getNationPowerScore(other) / myPower;
        let score = 0;

        // 外交相手としての価値。友好国・共通の敵を持つ国は高く評価する。
        score += relation * 0.42;
        if (sharedEnemy) score += 30;
        if (border) score += 12;
        if (navalReach) score += 4;
        if (other.allianceId !== -1 && other.allianceId === nation.allianceId) score -= 100;

        // 開戦候補としての価値。低い関係、隣接、経済的な獲得価値を加点。
        score += Math.max(0, -relation) * (doctrine === 'AGGRESSIVE' ? 0.95 : 0.62);
        score += Math.min(24, other.gdp / Math.max(100, nation.gdp) * 12);
        score += relativeThreat > 1 ? Math.min(28, (relativeThreat - 1) * 25) : 0;
        // 国力ガード（2.5倍超）に引っかかる相手は、関係を悪化させて自滅するだけなので避ける。
        if (relativeThreat > 2.5) score -= Math.min(40, (relativeThreat - 2.5) * 10);
        // 停戦中の相手は開戦できないため、外交相手としての優先度を下げる。
        if (isInTruce(nation, other)) score -= 25;
        // 隣接する格下国は領土的に邪魔な場合の圧力対象になりうるため優先度を上げる
        // （実際に邪魔かどうかは getTerritorialObstruction で別途判定する）。
        if (border && relativeThreat < 0.6 && other.tiles.length < nation.tiles.length && !other.isPuppet) {
            score += doctrine === 'AGGRESSIVE' ? 30 : 22;
        }

        if (nation.isolationismManual || isDefensiveNation(nation)) {
            // 防衛国家は国境侵犯と本土防衛を最優先する。
            score = border ? score + 32 : score - 28;
            if (other.tiles.some(tile => getHomeIslandTiles(nation).has(tile))) score += 160;
        }
        if (doctrine === 'DIPLOMATIC') score += relation > 55 ? 28 : -Math.max(0, -relation) * 0.3;
        if (doctrine === 'AGGRESSIVE') score += border ? 18 : 0;
        if (nation.sysBroad === '民主主義' && other.sysBroad === '民主主義') score -= 20;
        // 性格: 拡張志向は格下の隣国を、商業志向は友好国を優先する。
        const pers = personalityOf(nation);
        if (border && relativeThreat < 0.7) score += pers.expansion * 16;
        if (relation > 30) score += pers.commerce * 14;
        score += pers.risk * Math.max(0, -relation) * 0.12;
        if (nation.stability < 40) score -= 35;

        // 同点付近だけ揺らし、毎ターン同じ順序に固定されるのを防ぐ。
        score += Math.random() * 5;
        if (score > bestScore) {
            bestScore = score;
            best = other;
        }
    });
    return best;
}

// 開戦の期待効用。両陣営の連合国力・既存戦争・相手の不安定・
// 便乗機会（相手が他国と交戦中）・性格・指導者性格で決める。
// 正なら勝ち目があり、負に大きいほど自滅的。
function warUtility(nation, target) {
    const ownCoalition = getCoalitionPowerScore(nation);
    const targetCoalition = getCoalitionPowerScore(target);
    let utility = Math.log2(Math.max(0.05, ownCoalition / Math.max(1, targetCoalition))) * 1.15;
    utility += (55 - target.stability) * 0.012;
    utility += target.atWarWith.filter(id => id !== nation.id).length * 0.35; // 便乗機会
    utility -= nation.atWarWith.filter(id => id !== target.id).length * 0.55; // 二正面の負担
    if (nation.stability < 45) utility -= 0.5;
    const pers = personalityOf(nation);
    utility += pers.expansion * 0.45 + pers.military * 0.3 + pers.risk * 0.35 - pers.commerce * 0.2;
    if (leaderTraitOf(nation)?.ambitionMul) utility += 0.3;
    if (nation.leaderParanoia) utility += 0.45;
    if (nation.aiDoctrine === 'AGGRESSIVE') utility += 0.25;
    if (nation.aiDoctrine === 'DIPLOMATIC') utility -= 0.3;
    return utility;
}
// 関係悪化による開戦確率。決定論ではなく効用で割り引く。
// 関係-90以下でも、効用が大きく負（自滅）なら確率は低く抑える。
function relationWarChance(nation, target, relation, warThreshold) {
    const depth = clamp((warThreshold - relation) / 50, 0, 1.4);
    const utility = warUtility(nation, target);
    let chance = 0.06 + depth * 0.5 + utility * 0.22;
    if (relation < -90 && utility < -1.2) chance = Math.min(chance, 0.05);
    return clamp(chance, 0.01, 0.92);
}

function shouldOpenAnotherWar(nation, target) {
    if (!nation || !target || nation.atWarWith.length === 0) return true;
    if (isDefensiveNation(nation)) return false;
    const ownPower = getNationPowerScore(nation);
    const enemyPower = nation.atWarWith.reduce((sum, id) => {
        const enemy = nations.find(other => other.id === id);
        return sum + getNationPowerScore(enemy);
    }, 0);
    // 二正面作戦は、国力差が十分にあるか、相手が小国のときだけ許可する。
    return ownPower > enemyPower * 1.35 && ownPower > getNationPowerScore(target) * 1.6 && nation.stability > 55;
}

// 戦争中の実績を相手国ごとに蓄積し、合同講和会議の戦後処理に使う。
function recordWarContribution(nation, enemy, amount) {
    if (!nation || !enemy || !Number.isFinite(amount) || amount <= 0) return;
    nation.warContribution = nation.warContribution || {};
    nation.warContribution[enemy.id] = (nation.warContribution[enemy.id] || 0) + amount;
}

function getWarContribution(nation, enemy) {
    return Math.max(0, Number(nation?.warContribution?.[enemy?.id]) || 0);
}

// 講和条件を決めるための相対国力。軍事力だけでなく、戦争を継続する
// 経済・人口の余力も少し加味する。極端に小さい国の軍事力が 0 に近い
// 場合でも、Infinity が判定を壊さないように下限を設ける。
function getPeacePowerScore(nation) {
    const military = Math.max(1, nation.getMilitaryPower());
    const economic = Math.max(1, nation.gdp) * 0.08 + Math.max(1, nation.pop) * 0.01;
    return military + economic;
}

function getPeacePowerRatio(n1, n2) {
    const p1 = getPeacePowerScore(n1);
    const p2 = getPeacePowerScore(n2);
    return {
        ratio: Math.max(p1, p2) / Math.max(1, Math.min(p1, p2)),
        stronger: p1 >= p2 ? n1 : n2,
        weaker: p1 >= p2 ? n2 : n1
    };
}

// 国力差に応じた講和条件。白紙講和は膠着時だけに限定し、圧倒的な
// 優勢時には、少なくとも国境変更、状況次第では傀儡化まで進む。
function choosePeaceTypeByPower(n1, n2, warDuration = 0, roughTerrainRatio = 0) {
    const { ratio, stronger, weaker } = getPeacePowerRatio(n1, n2);
    // 傀儡化を戦争目的に開戦し、優勢側がその国なら講和で傀儡化が選ばれやすい。
    if (ratio >= 1.7 && stronger.warGoalPuppet?.[weaker.id] !== undefined && Math.random() < 0.7) {
        return 'PUPPET';
    }
    if (ratio >= 5) {
        if (weaker.stability < 45 || weaker.cities.length <= 2 || warDuration >= 18) {
            return 'PUPPET';
        }
        return 'ANNEX_BORDER';
    }
    if (ratio >= 3) {
        return Math.random() < 0.65 ? 'ANNEX_BORDER' : 'PARTIAL_PEACE';
    }
    if (ratio >= 1.7) {
        return Math.random() < 0.65 ? 'PARTIAL_PEACE' : 'ANNEX_BORDER';
    }
    if (roughTerrainRatio > 0.6 && ratio < 1.35) {
        return 'WHITE_PEACE';
    }
    return Math.random() < 0.75 ? 'WHITE_PEACE' : 'PARTIAL_PEACE';
}

function getMegaIndependentTerritoryFloor(nation) {
    if (activeScenario !== 'MEGA_NATIONS' || nation.isPuppet) return 0;
    // セーブデータには追加前の基準値がないため、最初に観測した規模を保護基準にする。
    if (!nation.megaCoreTiles) nation.megaCoreTiles = nation.tiles.length;
    return Math.max(30, Math.floor(nation.megaCoreTiles * 0.6));
}

function createMegaHomelandTiles(nation) {
    if (!nation.tiles.length) return [];
    const targetSize = Math.max(1, Math.floor(nation.tiles.length * 0.35));
    const capitalTile = nation.cities[0]?.tileIdx ?? nation.tiles[0];
    const homeland = new Set([capitalTile]);
    const queue = [capitalTile];

    for (let i = 0; i < queue.length && homeland.size < targetSize; i++) {
        const tileIdx = queue[i];
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width);
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
            const nx = x + dx;
            const ny = y + dy;
            const nextIdx = ny * width + nx;
            if (nx >= 0 && nx < width && ny >= 0 && ny < height &&
                ownerGrid[nextIdx] === nation.id && !homeland.has(nextIdx) && homeland.size < targetSize) {
                homeland.add(nextIdx);
                queue.push(nextIdx);
            }
        });
    }
    return [...homeland];
}

function canCedeMegaTerritory(nation, tileIdx) {
    if (activeScenario !== 'MEGA_NATIONS' || nation.isPuppet) return true;
    if (!nation.megaHomelandTiles?.length) nation.megaHomelandTiles = createMegaHomelandTiles(nation);

    // 首都は独立国の地理的な継続性を保つため、通常講和では割譲しない。
    if (nation.cities[0]?.tileIdx === tileIdx) return false;
    if (!nation.megaHomelandTiles.includes(tileIdx)) return true;

    const homelandRemaining = nation.megaHomelandTiles.filter(t => ownerGrid[t] === nation.id).length;
    const homelandMinimum = Math.ceil(nation.megaHomelandTiles.length * 0.6);
    return homelandRemaining > homelandMinimum;
}

function settleWarsAfterCoup(nation) {
    if (activeScenario === 'TOTALLER_KRIEG' || nation.atWarWith.length === 0) return;

    const enemies = [...nation.atWarWith];
    enemies.forEach(enemyId => {
        const enemy = nations.find(n => n.id === enemyId);
        if (!enemy || enemy.isDead || !nation.atWarWith.includes(enemyId)) return;

        const nationIsLosing = nation.getMilitaryPower() < enemy.getMilitaryPower() * 0.8;
        const canOfferTerms = getWarDuration(nation, enemy) >= 4;
        const type = nationIsLosing && canOfferTerms && Math.random() < 0.35
            ? 'PARTIAL_PEACE'
            : 'WHITE_PEACE';

        concludePeace(nation, enemy, type);
        log(`政変後の外交: ${nation.name}は${enemy.name}との戦争を${type === 'WHITE_PEACE' ? '白紙講和' : '限定的な譲歩'}で終結させました。`, "log-peace");
    });
}

/**
 * 本土から切り離され、別大陸の内陸に残った小さな飛び地を売却する。
 *
 * 飛び地は「同じ所有者のタイルでつながる連結成分」として扱う。
 * 海岸に接している領土は植民地・海外領土として残し、周囲を他国に
 * 囲まれた内陸の飛び地だけを対象にすることで、通常の海上領土を
 * 毎回売ってしまわないようにしている。
 */
function sellIsolatedEnclaves(reason = "") {
    if (activeScenario === 'TOTALLER_KRIEG') return;

    const directions = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    const getNeighbors = (tileIdx) => {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width);
        return directions
            .map(([dx, dy]) => {
                const nx = x + dx;
                const ny = y + dy;
                return (nx >= 0 && nx < width && ny >= 0 && ny < height)
                    ? ny * width + nx : -1;
            })
            .filter(idx => idx !== -1);
    };

    nations.filter(n => !n.isDead && n.tiles.length > 0).forEach(seller => {
        // 同じ年に同じ国が何度も売却するのを防ぐ。
        if (seller.lastEnclaveSaleYear === year) return;

        const owned = new Set(seller.tiles);
        const visited = new Set();
        const components = [];

        seller.tiles.forEach(start => {
            if (visited.has(start)) return;
            const component = [];
            const queue = [start];
            visited.add(start);
            for (let head = 0; head < queue.length; head++) {
                const tile = queue[head];
                component.push(tile);
                getNeighbors(tile).forEach(next => {
                    if (owned.has(next) && !visited.has(next)) {
                        visited.add(next);
                        queue.push(next);
                    }
                });
            }
            components.push(component);
        });

        if (components.length < 2) return;

        const capitalTile = seller.cities[0]?.tileIdx;
        const mainComponent = components.find(c => c.includes(capitalTile))
            || components.reduce((largest, current) => current.length > largest.length ? current : largest);
        const mainTile = capitalTile ?? mainComponent[0];
        const homeContinent = continentMap[mainTile];
        const maxSmallSize = Math.max(4, Math.min(24, Math.floor(seller.tiles.length * 0.15)));

        const candidates = components
            .filter(component => component !== mainComponent && component.length <= maxSmallSize)
            .filter(component => homeContinent !== -1 && continentMap[component[0]] !== homeContinent)
            .map(component => {
                const adjacentCounts = new Map();
                let touchesWater = false;
                component.forEach(tile => {
                    getNeighbors(tile).forEach(next => {
                        if (grid[next] === 0) {
                            touchesWater = true;
                        } else if (ownerGrid[next] !== seller.id && ownerGrid[next] !== -1) {
                            adjacentCounts.set(ownerGrid[next], (adjacentCounts.get(ownerGrid[next]) || 0) + 1);
                        }
                    });
                });
                if (touchesWater || adjacentCounts.size === 0) return null;

                const buyerId = [...adjacentCounts.entries()]
                    .sort((a, b) => b[1] - a[1])[0][0];
                const buyer = nations.find(n => n.id === buyerId && !n.isDead && n.id !== seller.id);
                return buyer ? { component, buyer } : null;
            })
            .filter(Boolean);

        // 一度の外交イベントで売るのは最大2区画。世界全体の領土が急変しすぎないようにする。
        candidates.slice(0, 2).forEach(({ component, buyer }) => {
            const transferred = new Set(component);
            const area = component.length;
            const price = Math.max(20, Math.round(area * (8 + seller.tech * 3)));
            const populationTransfer = Math.min(
                Math.floor(seller.pop * 0.08),
                Math.max(0, Math.floor(area * 40))
            );

            seller.tiles = seller.tiles.filter(tile => !transferred.has(tile));
            component.forEach(tile => {
                ownerGrid[tile] = buyer.id;
                if (!buyer.tiles.includes(tile)) buyer.tiles.push(tile);
            });

            seller.cities = seller.cities.filter(city => {
                if (!transferred.has(city.tileIdx)) return true;
                city.nationId = buyer.id;
                buyer.cities.push(city);
                return false;
            });

            // 売却益は売り手の国力に反映し、人口・土地は買い手へ移す。
            seller.gdp += price;
            seller.industry += Math.max(1, Math.floor(price / 80));
            seller.stability = Math.min(100, seller.stability + 2);
            seller.pop = Math.max(0, seller.pop - populationTransfer);
            buyer.pop += populationTransfer;
            buyer.industry += Math.max(1, Math.floor(area / 6));
            seller.lastEnclaveSaleYear = year;

            const context = reason ? `（${reason}）` : "";
            log(`飛び地売却${context}: ${seller.name}は${buyer.name}に${area}タイルを譲渡し、売却益として国力が向上しました。`, "log-peace");
            seller.addHistory(`飛び地売却: ${buyer.name}へ${area}タイル、国力 +${price}`);
            buyer.addHistory(`領土購入: ${seller.name}から${area}タイルを取得`);
        });

        if (candidates.length > 0) mapDirty = true;
    });
}

function getActiveWarTheaterCount() {
    const living = nations.filter(n => !n.isDead && n.atWarWith.length > 0);
    const visited = new Set();
    let theaters = 0;

    living.forEach(start => {
        if (visited.has(start.id)) return;
        theaters++;
        const queue = [start.id];
        visited.add(start.id);
        for (let i = 0; i < queue.length; i++) {
            const nation = nations.find(n => n.id === queue[i]);
            if (!nation) continue;
            nation.atWarWith.forEach(enemyId => {
                if (!visited.has(enemyId)) {
                    visited.add(enemyId);
                    queue.push(enemyId);
                }
            });
        }
    });
    return theaters;
}

function canStartMegaNationWar(n1, n2) {
    if (activeScenario !== 'MEGA_NATIONS') return true;

    // 一国が複数の独立戦争を始める挙動と、全世界同時開戦を避ける。
    if (n1.atWarWith.length > 0 || n2.atWarWith.length > 0) return false;
    const livingCount = nations.filter(n => !n.isDead).length;
    const maxTheaters = Math.max(1, Math.floor(livingCount / 4));
    return getActiveWarTheaterCount() < maxTheaters;
}

function declareWar(n1, n2, isIntervention = false, force = false) {
    if (n1.id === n2.id) return;
    if (n1.isDead || n2.isDead) return;

    // 宗主国と傀儡国、および傀儡国同士は絶対に戦わない
    if (!force && ((n1.isPuppet && n1.masterId === n2.id) || (n2.isPuppet && n2.masterId === n1.id))) return;
    if (!force && n1.isPuppet && n2.isPuppet && n1.masterId === n2.masterId && n1.masterId !== -1) return;

    // 大国協調体制（ウィーン体制）のメンバー同士は戦争しない
    if (!force && concertDuration > 0 && concertMembers.includes(n1.id) && concertMembers.includes(n2.id)) return;

    if (!force && !isIntervention && !canStartMegaNationWar(n1, n2)) return;

    // 停戦期間中は攻撃側の宣戦を禁止する（同盟防衛などの介入と強制開戦は除く）。
    if (!force && !isIntervention && isInTruce(n1, n2)) return;

    // 傀儡国の独自宣戦は宗主国の承認制。自治度が高いほど、宗主国と
    // 関係が良いほど承認されやすく、拒否されれば開戦しない。
    if (!force && !isIntervention && n1.isPuppet && n1.masterId !== -1 && n1.masterId !== n2.id) {
        const master = nations.find(m => m.id === n1.masterId);
        if (master && !master.isDead) {
            const approvalChance = clamp(0.15 + (n1.puppetAutonomy ?? 30) / 130
                + ((master.relations[n2.id] ?? 0) < -40 ? 0.25 : 0)
                - (master.atWarWith.length > 0 ? 0.15 : 0), 0.03, 0.9);
            if (Math.random() >= approvalChance) {
                log(`宗主国の制止: ${master.name}は傀儡国${n1.name}の対${n2.name}開戦を承認しませんでした。`, "log-info");
                n1.puppetDiscontent = clamp((n1.puppetDiscontent ?? 25) + 4, 0, 100);
                return;
            }
        }
    }

    if(n1.atWarWith.includes(n2.id)) return;
    n1.atWarWith.push(n2.id);
    if(!n2.atWarWith.includes(n1.id)) n2.atWarWith.push(n1.id);
    n1.warStartedAt ??= {};
    n2.warStartedAt ??= {};
    n1.warContribution ??= {};
    n2.warContribution ??= {};
    n1.warStartedAt[n2.id] = year;
    n2.warStartedAt[n1.id] = year;
    // 戦争スコア用に開戦時点の領土を記録する（占領率の基準）。
    n1.warStartTiles ??= {};
    n2.warStartTiles ??= {};
    n1.warStartTiles[n2.id] = n1.tiles.length;
    n2.warStartTiles[n1.id] = n2.tiles.length;
    n1.warContribution[n2.id] = 0;
    n2.warContribution[n1.id] = 0;
    worldTension = Math.min(100, worldTension + 5);
    log(`戦争: ${n1.name}が${n2.name}に宣戦布告しました！（緊張度: ${worldTension.toFixed(1)}%）`, "log-war");
    n1.addHistory(`宣戦布告: 対${n2.name}`);
    n2.addHistory(`宣戦布告される: ${n1.name}より`);
    mapDirty = true;

    // 宗主国による防衛
    if (n2.isPuppet && n2.masterId !== -1) {
        const master = nations.find(m => m.id === n2.masterId);
        if (master && !master.isDead && master.id !== n1.id) {
            // 攻撃側（n1）が宗主国自身、または別の傀儡国（同じ宗主国）でない場合のみ、宗主国が防衛参戦
            if (n1.id !== master.id && !(n1.isPuppet && n1.masterId === master.id)) {
                if (!master.atWarWith.includes(n1.id)) {
                     log(`${n2.name}の宗主国である${master.name}が保護義務を履行し、参戦しました。`, "log-war");
                     declareWar(master, n1, true);
                }
            }
        }
    }

    // 傀儡国も参戦
    nations.forEach(puppet => {
        if (puppet.isPuppet && puppet.masterId === n1.id && !puppet.isDead) {
            // 敵国（n2）が傀儡国自身の宗主国、または同じ宗主国を持つ傀儡国でない場合のみ参戦
            if (n2.id !== puppet.masterId && !(n2.isPuppet && n2.masterId === puppet.masterId)) {
                if (!puppet.atWarWith.includes(n2.id)) {
                    puppet.atWarWith.push(n2.id);
                    if (!n2.atWarWith.includes(puppet.id)) n2.atWarWith.push(puppet.id);
                    log(`${n1.name}の傀儡国、${puppet.name}が参戦しました。`, "log-war");
                }
            }
        }
        if (puppet.isPuppet && puppet.masterId === n2.id && !puppet.isDead) {
            // 敵国（n1）が傀儡国自身の宗主国、または同じ宗主国を持つ傀儡国でない場合のみ参戦
            if (n1.id !== puppet.masterId && !(n1.isPuppet && n1.masterId === puppet.masterId)) {
                if (!puppet.atWarWith.includes(n1.id)) {
                    puppet.atWarWith.push(n1.id);
                    if (!n1.atWarWith.includes(puppet.id)) n1.atWarWith.push(puppet.id);
                    log(`${n2.name}の傀儡国、${puppet.name}が参戦しました。`, "log-war");
                }
            }
        }
    });

    // 同盟国の介入 (防御側n2の味方のみ)
    // n2の同盟国をチェック
    n2.allies.forEach(allyId => {
        const ally = nations.find(a => a.id === allyId);
        if (ally && !ally.isDead && !ally.atWarWith.includes(n1.id) && ally.id !== n1.id) {
            // 同盟国（ally）と攻撃側（n1）が宗主国・傀儡国の関係にある場合は介入しない
            if ((ally.isPuppet && ally.masterId === n1.id) || (n1.isPuppet && n1.masterId === ally.id)) return;
            if (ally.isPuppet && n1.isPuppet && ally.masterId === n1.masterId && ally.masterId !== -1) return;

            // 参戦判定: 距離・関係・疲弊・既存戦争で確率が変わる。
            // 近く、関係が良く、疲弊していない同盟国ほど確実に参戦する。
            let interventionChance = activeScenario === 'MEGA_NATIONS' ? 0.4 : 0.72;
            const relToDefender = ally.relations[n2.id] ?? 0;
            const relToAttacker = ally.relations[n1.id] ?? 0;
            interventionChance += clamp(relToDefender, -50, 100) * 0.0016;
            interventionChance -= clamp(relToAttacker, 0, 100) * 0.002;
            interventionChance -= Math.min(0.3, (ally.aiWarWeariness || 0) * 0.004);
            interventionChance -= ally.atWarWith.length * 0.12;
            if (ally.centroid && n2.centroid && width > 0) {
                const distRatio = Math.hypot(ally.centroid.x - n2.centroid.x,
                    ally.centroid.y - n2.centroid.y) / width;
                interventionChance -= clamp(distRatio - 0.25, 0, 0.5) * 0.45;
            }
            if (isNeighbor(ally, n1)) interventionChance += 0.1;
            interventionChance = clamp(interventionChance, 0.08, 0.96);
            if (Math.random() < interventionChance) {
                let reason = `${n2.name}との同盟に基づき`;
                if (n2.allianceId !== -1 && n2.allianceId === ally.allianceId) {
                    const alliance = alliances.find(a => a.id === n2.allianceId);
                    if (alliance) reason = `同盟ブロック「${alliance.name}」の義務として`;
                }
                log(`同盟義務: ${ally.name}は${reason}、${n1.name}に宣戦布告しました！`, "log-war");
                declareWar(ally, n1, true);
            } else {
                log(`同盟不履行: ${ally.name}は${n2.name}への援軍を拒否しました...(関係悪化)`, "log-info");
                // 関係悪化
                breakAlliance(n2, ally);
                n2.relations[ally.id] = -50;
                ally.relations[n2.id] = -50;
            }
        }
    });
}

function concludePeace(n1, n2, type) {
    // Determine winner/loser if applicable
    let winner = n1, loser = n2;
    if (type === 'ISLAND_EXPEL') {
        winner = isDefensiveNation(n1) ? n1 : n2;
        loser = winner.id === n1.id ? n2 : n1;
    }
    if (n2.getMilitaryPower() > n1.getMilitaryPower()) {
        if (type !== 'ISLAND_EXPEL') {
            winner = n2;
            loser = n1;
        }
    }

    // 複数国が参加する戦争では、二国間講和を連続して適用せず
    // 「合同講和会議」として戦争全体を一度に処理する。
    if (resolvePeaceConference(winner, loser, type)) return;

    // 徹底抗戦シナリオ: 完全決着(傀儡化)以外はすべて拒否して戦争継続
    if (activeScenario === 'TOTALLER_KRIEG') {
        if (type !== 'PUPPET') {
            return; // 戦争継続
        }
    }

    n1.atWarWith = n1.atWarWith.filter(id => id !== n2.id);
    n2.atWarWith = n2.atWarWith.filter(id => id !== n1.id);
    if (n1.warStartedAt) delete n1.warStartedAt[n2.id];
    if (n2.warStartedAt) delete n2.warStartedAt[n1.id];
    if (n1.warContribution) delete n1.warContribution[n2.id];
    if (n2.warContribution) delete n2.warContribution[n1.id];
    if (n1.warStartTiles) delete n1.warStartTiles[n2.id];
    if (n2.warStartTiles) delete n2.warStartTiles[n1.id];
    recordTruce(n1, n2, peaceTermsFor(type).truceYears);
    // 全ての講和で関係値を型ごとの下限まで戻し、停戦明けの即時再宣戦を防ぐ。
    applyPeaceRelations(n1, n2, type);
    // 終戦後は厭戦感情を徐々に解消する。別の戦争が残っている場合は一部だけ回復。
    n1.aiWarWeariness = Math.max(0, (n1.aiWarWeariness || 0) - 25);
    n2.aiWarWeariness = Math.max(0, (n2.aiWarWeariness || 0) - 25);

    if (type === 'ISLAND_EXPEL') {
        const startTile = winner.cities.length > 0 ? winner.cities[0].tileIdx : winner.tiles[0];
        const homeIsland = getLandComponentFromTile(startTile);
        const expelledTiles = loser.tiles.filter(tile => homeIsland.has(tile));
        expelledTiles.forEach(tile => {
            ownerGrid[tile] = winner.id;
            winner.tiles.push(tile);
        });
        loser.tiles = loser.tiles.filter(tile => !homeIsland.has(tile));
        for (let i = loser.cities.length - 1; i >= 0; i--) {
            if (homeIsland.has(loser.cities[i].tileIdx)) {
                const city = loser.cities[i];
                city.nationId = winner.id;
                winner.cities.push(city);
                loser.cities.splice(i, 1);
            }
        }
        log(`島嶼防衛講和: ${loser.name}は${winner.name}の島から撤退し、島外領土は併合されずに現状維持となりました。`, "log-peace");
        winner.addHistory(`島嶼防衛講和: ${loser.name}を本土島から排除`);
        loser.addHistory(`島嶼防衛講和: ${winner.name}の島から撤退`);
        mapDirty = true;
    } else if (type === 'WHITE_PEACE') {
        log(`白紙講和: ${n1.name}と${n2.name}が現状維持で停戦しました。`, "log-peace");
        n1.addHistory(`白紙講和: ${n2.name}と停戦`);
        n2.addHistory(`白紙講和: ${n1.name}と停戦`);
    } else if (type === 'PARTIAL_PEACE') {
        // Transfer some cities as a condition
        // 勝者の本国に近い都市を優先的に割譲させる
        const maxCitiesToTransfer = activeScenario === 'MEGA_NATIONS' ? 1 : 2;
        const citiesToPreserve = activeScenario === 'MEGA_NATIONS' && !loser.isPuppet ? 2 : 1;
        const minimumRemainingTiles = getMegaIndependentTerritoryFloor(loser);
        // 都市一つの周囲を割譲すると最大で約121タイル失うため、下限を割る場合は都市割譲をしない。
        const canCedeCity = loser.isPuppet || loser.tiles.length - 121 >= minimumRemainingTiles;
        const numCitiesToTransfer = canCedeCity
            ? Math.min(loser.cities.length - citiesToPreserve, maxCitiesToTransfer)
            : 0;
        
        if (numCitiesToTransfer > 0) {
            // 距離計算用ヘルパー
            const getDist = (c1, c2) => {
                const dx = (c1.tileIdx % width) - c2.x;
                const dy = Math.floor(c1.tileIdx / width) - c2.y;
                return dx*dx + dy*dy;
            };

            // 勝者の重心に近い順にソート
            const candidateCities = loser.cities.filter(city =>
                (activeScenario !== 'MEGA_NATIONS' || loser.isPuppet || city !== loser.cities[0]) &&
                canCedeMegaTerritory(loser, city.tileIdx)
            );
            const sortedCities = candidateCities.sort((a, b) => {
                return getDist(a, winner.centroid) - getDist(b, winner.centroid);
            });

            const citiesToTake = sortedCities.slice(0, numCitiesToTransfer);

            citiesToTake.forEach(city => {
                // loser.citiesから削除
                loser.cities = loser.cities.filter(c => c !== city);
                
                city.nationId = winner.id;
                winner.cities.push(city);
                
                // 周辺タイルの譲渡
                const cx = city.tileIdx % width;
                const cy = Math.floor(city.tileIdx / width);
                const radius = 5;
                for (let dy = -radius; dy <= radius; dy++) {
                    for (let dx = -radius; dx <= radius; dx++) {
                        const nx = cx + dx;
                        const ny = cy + dy;
                        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                            const idx = ny * width + nx;
                            if (ownerGrid[idx] === loser.id && canCedeMegaTerritory(loser, idx)) {
                                ownerGrid[idx] = winner.id;
                                winner.tiles.push(idx);
                                loser.tiles = loser.tiles.filter(t => t !== idx);
                            }
                        }
                    }
                }
            });
            log(`途中講和: ${loser.name}が領土を割譲し、${winner.name}と和平しました。`, "log-peace");
            winner.addHistory(`講和(勝利): ${loser.name}より領土獲得`);
            loser.addHistory(`講和(敗北): ${winner.name}へ領土割譲`);
        } else {
            log(`和平: ${n1.name}と${n2.name}が停戦合意しました。`, "log-peace");
        }
    } else if (type === 'ANNEX_BORDER') {
        // 国境地帯の割譲。大規模国家モードでは戦後の国境修正に留める。
        const borderTransferRatio = activeScenario === 'MEGA_NATIONS' ? 0.1 : 0.2;
        const minimumRemainingTiles = getMegaIndependentTerritoryFloor(loser);
        const maximumTransfer = Math.max(0, loser.tiles.length - minimumRemainingTiles);
        const targetCount = Math.min(Math.floor(loser.tiles.length * borderTransferRatio), maximumTransfer);
        
        // 1. 直接接触しているタイルを特定
        let borderTiles = [];
        for(const tIdx of loser.tiles) {
            const cx = tIdx % width;
            const cy = Math.floor(tIdx / width);
            let isBorder = false;
            const neighbors = [[0,1],[0,-1],[1,0],[-1,0]];
            for(const [dx, dy] of neighbors) {
                let nx=cx+dx, ny=cy+dy;
                if(nx>=0 && nx<width && ny>=0 && ny<height) {
                    let nIdx = ny*width+nx;
                    if(ownerGrid[nIdx] === winner.id) {
                        isBorder = true;
                        break;
                    }
                }
            }
            if(isBorder) borderTiles.push(tIdx);
        }

        if (borderTiles.length > 0 && targetCount > 0) {
            // 国境全域を初期集合にすると目標面積を超えるため、限定した一地点から進める。
            const seedTile = borderTiles[Math.floor(Math.random() * borderTiles.length)];
            const queue = [seedTile];
            const takenSet = new Set([seedTile]);
            
            let head = 0;
            while(head < queue.length && takenSet.size < targetCount) {
                const curr = queue[head++];
                const cx = curr % width;
                const cy = Math.floor(curr / width);

                const neighbors = [[0,1],[0,-1],[1,0],[-1,0]];
                for(const [dx, dy] of neighbors) {
                    let nx=cx+dx, ny=cy+dy;
                    if(nx>=0 && nx<width && ny>=0 && ny<height) {
                        let nIdx = ny*width+nx;
                        if(ownerGrid[nIdx] === loser.id && !takenSet.has(nIdx) && canCedeMegaTerritory(loser, nIdx)) {
                            takenSet.add(nIdx);
                            queue.push(nIdx);
                        }
                    }
                }
            }

            // 領土移譲
            takenSet.forEach(tIdx => {
                ownerGrid[tIdx] = winner.id;
                winner.tiles.push(tIdx);
            });
            loser.tiles = loser.tiles.filter(t => !takenSet.has(t));

            // 都市移譲
            for(let i=loser.cities.length-1; i>=0; i--) {
                const city = loser.cities[i];
                if(ownerGrid[city.tileIdx] === winner.id) {
                    city.nationId = winner.id;
                    winner.cities.push(city);
                    loser.cities.splice(i, 1);
                }
            }
            log(`国境割譲: ${loser.name}は国境地帯を${winner.name}に割譲しました。`, "log-peace");
            winner.addHistory(`講和(勝利): ${loser.name}より国境地帯を獲得`);
            loser.addHistory(`講和(敗北): ${winner.name}へ国境地帯を割譲`);
        } else {
             log(`和平: ${n1.name}と${n2.name}が停戦合意しました。`, "log-peace");
        }

    } else if (type === 'PUPPET') {
        // 傀儡化時に領土の2/3（通常）または1/2（大規模モード）を宗主国が吸収するが、綺麗な国境にするために
        // 敗戦国の首都を中心に残し、残りを割譲させる (BFS)
        const totalTiles = loser.tiles.length;
        const targetKeep = (activeScenario === 'MEGA_NATIONS') ? Math.ceil(totalTiles / 2) : Math.ceil(totalTiles / 3);
        
        // 首都または最初のタイルを起点にする
        let startTile = -1;
        if (loser.cities.length > 0) {
            startTile = loser.cities[0].tileIdx;
        } else if (loser.tiles.length > 0) {
            startTile = loser.tiles[0];
        }

        const keepSet = new Set();
        if (startTile !== -1) {
            const queue = [startTile];
            keepSet.add(startTile);

            let head = 0;
            while(head < queue.length && keepSet.size < targetKeep) {
                const curr = queue[head++];
                const cx = curr % width;
                const cy = Math.floor(curr / width);

                const neighbors = [
                    [cx+1, cy], [cx-1, cy], [cx, cy+1], [cx, cy-1]
                ];

                for(const [nx, ny] of neighbors) {
                    if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                        const nIdx = ny * width + nx;
                        // 自分の領土かつ未訪問なら追加
                        if (ownerGrid[nIdx] === loser.id && !keepSet.has(nIdx)) {
                            keepSet.add(nIdx);
                            queue.push(nIdx);
                            if (keepSet.size >= targetKeep) break;
                        }
                    }
                }
            }
        }

        // keepSetに含まれない領土をすべて勝者に移譲
        const originalTiles = [...loser.tiles];
        loser.tiles = []; // 一旦クリアして再構築

        originalTiles.forEach(tIdx => {
            if (keepSet.has(tIdx)) {
                loser.tiles.push(tIdx);
            } else {
                ownerGrid[tIdx] = winner.id;
                winner.tiles.push(tIdx);
            }
        });

        // 都市の委譲判定
        for(let i=loser.cities.length-1; i>=0; i--) {
            const city = loser.cities[i];
            if(ownerGrid[city.tileIdx] === winner.id) {
                city.nationId = winner.id;
                winner.cities.push(city);
                loser.cities.splice(i, 1);
            }
        }

        // 大規模国家モードの場合、複数の傀儡国家を樹立する
        if (activeScenario === 'MEGA_NATIONS' && loser.cities.length >= 2) {
            // keepSetの中の都市をリスト化
            const keepCities = [...loser.cities];
            
            // 最大3つの傀儡国に分割（元のloser rump + 1〜2つの新傀儡国）
            const maxPuppets = Math.min(3, keepCities.length);
            
            if (maxPuppets >= 2) {
                // 各傀儡国の中心となる都市
                const puppetCenters = [];
                for (let k = 0; k < maxPuppets; k++) {
                    puppetCenters.push(keepCities[k]);
                }

                // マルチソースBFSによる領域分割
                const queue = [];
                const assignedPuppet = {}; // tileIdx -> puppetIdx
                
                puppetCenters.forEach((city, idx) => {
                    queue.push({ tileIdx: city.tileIdx, puppetIdx: idx });
                    assignedPuppet[city.tileIdx] = idx;
                });

                let head = 0;
                while (head < queue.length) {
                    const { tileIdx, puppetIdx } = queue[head++];
                    const cx = tileIdx % width;
                    const cy = Math.floor(tileIdx / width);

                    const neighbors = [
                        [cx+1, cy], [cx-1, cy], [cx, cy+1], [cx, cy-1]
                    ];

                    for (const [nx, ny] of neighbors) {
                        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                            const nIdx = ny * width + nx;
                            // keepSet（敗者領土内）かつ未割り当てのタイル
                            if (keepSet.has(nIdx) && assignedPuppet[nIdx] === undefined) {
                                assignedPuppet[nIdx] = puppetIdx;
                                queue.push({ tileIdx: nIdx, puppetIdx });
                            }
                        }
                    }
                }

                // 割り当てから漏れたタイルはpuppet 0（元のloser）に
                keepSet.forEach(tIdx => {
                    if (assignedPuppet[tIdx] === undefined) {
                        assignedPuppet[tIdx] = 0;
                    }
                });

                // 各puppetにタイルを振り分け
                const puppetTiles = Array.from({ length: maxPuppets }, () => []);
                keepSet.forEach(tIdx => {
                    const idx = assignedPuppet[tIdx];
                    puppetTiles[idx].push(tIdx);
                });

                // puppet 0（元のloser）の更新
                loser.tiles = puppetTiles[0];
                loser.isPuppet = true;
                loser.masterId = winner.id;
                loser.puppetSince = year;
        loser.puppetAutonomy = 15;
        loser.puppetDiscontent = 40;
                loser.updateName();
                loser.stability = 50;
                winner.relations[loser.id] = 100;
                loser.relations[winner.id] = 100;

                // 都市の再配置（puppet 0の都市以外を新しい傀儡国へ）
                const citiesByPuppet = Array.from({ length: maxPuppets }, () => []);
                loser.cities.forEach(city => {
                    const idx = assignedPuppet[city.tileIdx];
                    if (idx !== undefined) {
                        citiesByPuppet[idx].push(city);
                    } else {
                        citiesByPuppet[0].push(city);
                    }
                });
                loser.cities = citiesByPuppet[0];

                // 新しい傀儡国の生成 (idx >= 1)
                for (let idx = 1; idx < maxPuppets; idx++) {
                    const newPuppet = new Nation();
                    inheritIsolationism(loser, newPuppet);
                    inheritNameCulture(newPuppet, loser);

                    // 中心の都市名をもとに基本名を決定
                    const capCity = puppetCenters[idx];
                    newPuppet.baseName = isFixedProperNamesEnabled
                        ? loser.baseName
                        : capCity.name.replace(/府|市|領|国|共和国|王国|帝国/g, "");
                    if (!newPuppet.baseName || isLivingBaseNameTaken(newPuppet.baseName, newPuppet.id)) {
                        newPuppet.baseName = variantBaseName(loser.baseName, capCity.tileIdx,
                            loser.centroid?.x, loser.centroid?.y, newPuppet.cultureType, newPuppet.id)
                            || (loser.baseName + "臨時");
                    }
                    
                    let newH = Math.floor(Math.random() * 360);
                    if (winner.color.startsWith('hsl')) {
                        const m = winner.color.match(/\d+/);
                        if (m) {
                            newH = (parseInt(m[0]) + idx * 40) % 360;
                        }
                    }
                    newPuppet.color = `hsl(${newH}, 75%, 55%)`;
                    newPuppet.tech = loser.tech;
                    
                    // 統計情報の配分
                    const ratio = puppetTiles[idx].length / keepSet.size;
                    newPuppet.pop = Math.max(1000, Math.floor(loser.pop * ratio));
                    newPuppet.gdp = Math.max(100, Math.floor(loser.gdp * ratio));
                    newPuppet.soldiers = Math.floor(newPuppet.pop * 0.1);
                    
                    newPuppet.isPuppet = true;
                    newPuppet.masterId = winner.id;
                    newPuppet.puppetSince = year;
        newPuppet.puppetAutonomy = 15;
        newPuppet.puppetDiscontent = 40;
                    newPuppet.stability = 70;
                    
                    // タイルと都市の割り当て
                    newPuppet.tiles = puppetTiles[idx];
                    puppetTiles[idx].forEach(tIdx => {
                        ownerGrid[tIdx] = newPuppet.id;
                    });
                    newPuppet.cities = citiesByPuppet[idx];
                    newPuppet.cities.forEach(c => {
                        c.nationId = newPuppet.id;
                    });

                    newPuppet.updateName();
                    
                    winner.relations[newPuppet.id] = 100;
                    newPuppet.relations[winner.id] = 100;
                    newPuppet.updateCentroid();

                    nations.push(newPuppet);
                    rememberRegionName(newPuppet, capCity.tileIdx);

                    newPuppet.addHistory(`建国: ${winner.name}の傀儡国として独立`);
                    log(`分割傀儡化: 新たな傀儡国「${newPuppet.name}」が${winner.name}の保護下で建国されました。`, "log-war");
                }

                log(`戦後処理: ${loser.name}は分割され、複数の傀儡国家となりました。`, "log-war");
                winner.addHistory(`講和(大規模勝利): ${loser.name}を分割傀儡化`);
                loser.addHistory(`講和(敗北): 分割され傀儡国となる`);

            } else {
                // 1都市しかない場合は通常の単一傀儡化
                loser.isPuppet = true;
                loser.masterId = winner.id;
                loser.puppetSince = year;
        loser.puppetAutonomy = 15;
        loser.puppetDiscontent = 40;
                loser.updateName();
                loser.stability = 50;
                winner.relations[loser.id] = 100;
                loser.relations[winner.id] = 100;
                log(`戦後処理: ${loser.name}は${winner.name}の傀儡国となりました。`, "log-war");
                winner.addHistory(`講和(完全勝利): ${loser.name}を傀儡化`);
                loser.addHistory(`講和(完全敗北): ${winner.name}の傀儡となる`);
            }
        } else {
            // 通常モードまたは都市数が不足している場合
            loser.isPuppet = true;
            loser.masterId = winner.id;
            loser.puppetSince = year;
        loser.puppetAutonomy = 15;
        loser.puppetDiscontent = 40;
            loser.updateName();
            loser.stability = 50;
            winner.relations[loser.id] = 100;
            loser.relations[winner.id] = 100;
            log(`戦後処理: ${loser.name}は${winner.name}の傀儡国となりました。`, "log-war");
            winner.addHistory(`講和(完全勝利): ${loser.name}を傀儡化`);
            loser.addHistory(`講和(完全敗北): ${winner.name}の傀儡となる`);
        }
        
        // 敗戦国の傀儡国を戦勝国へ委譲
        nations.forEach(vassal => {
            if (vassal.isPuppet && vassal.masterId === loser.id && !vassal.isDead) {
                vassal.masterId = winner.id;
                vassal.updateName();
                log(`戦勝国による処分: ${vassal.name}の宗主権が${winner.name}に移譲されました。`, "log-war");
            }
        });

    } else {
        log(`和平: ${n1.name}と${n2.name}が停戦合意しました。`, "log-peace");
    }

    // どの講和条件でも、戦争で残った別大陸の内陸飛び地を近隣国へ売却する。
    sellIsolatedEnclaves("講和");
}

/**
 * 複数国戦争の合同講和会議。
 * 戦勝国が複数いる場合や同盟対同盟の戦争で発動し、敗戦国の領土を戦勝国の
 * 既存国境からの多始点拡張で分配する。PUPPET の場合は首都周辺を
 * 敗戦国の残存国家として残し、それ以外の講和条件は従来処理に任せる。
 */
function resolvePeaceConference(initialWinner, defeated, type) {
    if (!initialWinner || !defeated || initialWinner.isDead || defeated.isDead ||
        activeScenario === 'TOTALLER_KRIEG') return false;

    const participants = [];
    const visited = new Set();
    const queue = [initialWinner.id, defeated.id];
    while (queue.length) {
        const id = queue.shift();
        if (visited.has(id)) continue;
        visited.add(id);
        const nation = nations.find(n => n.id === id);
        if (!nation || nation.isDead) continue;
        participants.push(nation);
        nation.atWarWith.forEach(enemyId => {
            if (!visited.has(enemyId)) queue.push(enemyId);
        });
    }
    if (participants.length < 3) return false;

    const defeatedSide = defeated.allianceId !== -1
        ? participants.filter(n => n.allianceId === defeated.allianceId)
        : [defeated];
    const coalition = participants.filter(n => !defeatedSide.includes(n));
    if (coalition.length === 0) return false;

    defeatedSide.forEach(target => {
        if (!target.isDead) resolveSinglePeaceConference(initialWinner, target, type);
        coalition.forEach(n => {
            recordTruce(n, target, peaceTermsFor(type).truceYears);
            applyPeaceRelations(n, target, type);
        });
    });
    participants.forEach(n => {
        n.atWarWith = n.atWarWith.filter(id => !participants.some(p => p.id === id));
        if (n.warStartedAt) participants.forEach(p => delete n.warStartedAt[p.id]);
    });
    log(`合同講和会議: ${participants.map(n => n.name).join('、')}が戦争全体の終戦条件を一括決定しました。`, 'log-peace');
    return true;
}

function resolveSinglePeaceConference(initialWinner, defeated, type) {
    if (!initialWinner || !defeated || initialWinner.isDead || defeated.isDead) return false;

    const coalition = nations.filter(n =>
        !n.isDead && n.id !== defeated.id && n.atWarWith.includes(defeated.id)
    );
    if (!coalition.includes(initialWinner) || coalition.length < 1) return false;

    // 戦闘記録がない旧セーブデータにも最低限の発言力を残しつつ、実績差を反映する。
    const contributionScores = new Map(
        coalition.map(n => [n.id, Math.max(1, getWarContribution(n, defeated))])
    );
    const maxContribution = Math.max(...contributionScores.values());
    const contributionWeights = new Map(coalition.map(n => [
        n.id,
        0.7 + 1.3 * (contributionScores.get(n.id) / maxContribution)
    ]));

    // 白紙講和は領土処理をせず会議による一括停戦だけを行う。
    // PARTIAL_PEACE / ANNEX_BORDER は下の分配処理で国境地帯だけを割譲する。
    if (type !== 'PUPPET' && type !== 'PARTIAL_PEACE' && type !== 'ANNEX_BORDER') {
        coalition.forEach(n => {
            n.atWarWith = n.atWarWith.filter(id => id !== defeated.id);
            if (n.warStartedAt) delete n.warStartedAt[defeated.id];
        });
        defeated.atWarWith = defeated.atWarWith.filter(id => !coalition.some(n => n.id === id));
        if (defeated.warStartedAt) coalition.forEach(n => delete defeated.warStartedAt[n.id]);
        defeated.addHistory(`合同講和会議: ${coalition.map(n => n.name).join('、')}と停戦`);
        coalition.forEach(n => {
            if (n.warContribution) delete n.warContribution[defeated.id];
        });
        if (defeated.warContribution) coalition.forEach(n => delete defeated.warContribution[n.id]);
        return true;
    }

    const originalTiles = [...defeated.tiles];
    if (originalTiles.length < 2) return false;

    // PUPPET は首都とその周辺（35%）を残す。PARTIAL/ANNEX は割譲分だけを
    // 分配し、残り（85%/70%）は敗戦国に残る。小国・首都を失っている
    // PUPPET対象は消滅させる。
    let rumpTiles = new Set();
    const keepRatio = type === 'PUPPET' ? 0.35 : (type === 'ANNEX_BORDER' ? 0.70 : 0.85);
    const canKeepRump = type === 'PUPPET'
        ? (defeated.cities.length >= 2 && originalTiles.length >= 80)
        : originalTiles.length >= 10;
    if (canKeepRump) {
        const capital = defeated.cities[0]?.tileIdx ?? originalTiles[0];
        const keepCount = Math.max(1, Math.floor(originalTiles.length * keepRatio));
        const queue = [capital];
        rumpTiles.add(capital);
        for (let head = 0; head < queue.length && rumpTiles.size < keepCount; head++) {
            const tile = queue[head];
            const x = tile % width, y = Math.floor(tile / width);
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const nx = x + dx, ny = y + dy;
                if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
                const next = ny * width + nx;
                if (ownerGrid[next] === defeated.id && !rumpTiles.has(next)) {
                    rumpTiles.add(next);
                    queue.push(next);
                    if (rumpTiles.size >= keepCount) break;
                }
            }
        }
    }

    const distributable = originalTiles.filter(t => !rumpTiles.has(t));
    if (distributable.length === 0) return false;

    // 戦前から接していた国境を種にする。接触していない国は重心を種にし、
    // 既存の位置関係が大きく崩れないようにする。
    const seeds = new Map(coalition.map(n => [n.id, []]));
    const targetSet = new Set(distributable);
    distributable.forEach(tile => {
        const x = tile % width, y = Math.floor(tile / width);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const owner = ownerGrid[ny * width + nx];
            const nation = coalition.find(n => n.id === owner);
            if (nation) seeds.get(nation.id).push(tile);
        }
    });
    coalition.forEach(n => {
        if (seeds.get(n.id).length === 0) {
            const c = n.visualCentroid || n.centroid;
            let nearest = distributable[0];
            let best = Infinity;
            distributable.forEach(tile => {
                const x = tile % width, y = Math.floor(tile / width);
                const d = (x - c.x) ** 2 + (y - c.y) ** 2;
                if (d < best) { best = d; nearest = tile; }
            });
            seeds.get(n.id).push(nearest);
        }
    });

    // 多始点ダイクストラ。山・大河を越える境界を避け、滑らかな国境にする。
    const ownerByTile = new Map();
    const costByTile = new Map();
    const frontier = [];
    coalition.forEach(n => seeds.get(n.id).forEach(tile => {
        if (!targetSet.has(tile)) return;
        if (!costByTile.has(tile)) {
            costByTile.set(tile, 0);
            ownerByTile.set(tile, n.id);
            frontier.push({ tile, cost: 0, owner: n.id });
        }
    }));
    while (frontier.length) {
        frontier.sort((a, b) => b.cost - a.cost);
        const current = frontier.pop();
        if (current.cost !== costByTile.get(current.tile) || current.owner !== ownerByTile.get(current.tile)) continue;
        const x = current.tile % width, y = Math.floor(current.tile / width);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const next = ny * width + nx;
            if (!targetSet.has(next)) continue;
            const terrain = grid[next];
            const step = terrain === 2 ? 5 : (terrain === 4 ? 4 : (terrain === 3 ? 3 : 1));
            const weight = contributionWeights.get(current.owner) || 1;
            const nextCost = current.cost + step / weight;
            if (!costByTile.has(next) || nextCost < costByTile.get(next)) {
                costByTile.set(next, nextCost);
                ownerByTile.set(next, current.owner);
                frontier.push({ tile: next, cost: nextCost, owner: current.owner });
            }
        }
    }

    coalition.forEach(n => { n.tiles = n.tiles.filter(t => !targetSet.has(t)); });
    defeated.tiles = [...rumpTiles];
    originalTiles.forEach(tile => {
        if (rumpTiles.has(tile)) {
            ownerGrid[tile] = defeated.id;
            return;
        }
        const ownerId = ownerByTile.get(tile) ?? initialWinner.id;
        ownerGrid[tile] = ownerId;
        const nation = coalition.find(n => n.id === ownerId) || initialWinner;
        nation.tiles.push(tile);
    });

    coalition.forEach(n => {
        n.cities = n.cities.filter(city => !targetSet.has(city.tileIdx));
    });
    const remainingCities = [];
    defeated.cities.forEach(city => {
        if (rumpTiles.has(city.tileIdx)) {
            city.nationId = defeated.id;
            remainingCities.push(city);
        } else {
            const ownerId = ownerByTile.get(city.tileIdx) ?? initialWinner.id;
            const nation = coalition.find(n => n.id === ownerId) || initialWinner;
            city.nationId = nation.id;
            nation.cities.push(city);
        }
    });
    defeated.cities = remainingCities;

    const master = coalition.reduce((best, n) => {
        const bestScore = contributionScores.get(best.id) * Math.max(1, best.getMilitaryPower());
        const currentScore = contributionScores.get(n.id) * Math.max(1, n.getMilitaryPower());
        return currentScore > bestScore ? n : best;
    }, initialWinner);
    if (type === 'PUPPET' && canKeepRump) {
        defeated.isPuppet = true;
        defeated.masterId = master.id;
        defeated.puppetSince = year;
        defeated.puppetAutonomy = 15;
        defeated.puppetDiscontent = 40;
        defeated.stability = 50;
        master.relations[defeated.id] = 100;
        defeated.relations[master.id] = 100;
    } else if (type === 'PUPPET') {
        defeated.isDead = true;
        defeated.pop = 0;
        defeated.cities = [];
    } else {
        // 割譲講和: 独立は保ち、安定度だけ削れる。
        defeated.stability = clamp(defeated.stability - (type === 'ANNEX_BORDER' ? 12 : 6), 0, 100);
    }

    coalition.forEach(n => {
        n.atWarWith = n.atWarWith.filter(id => id !== defeated.id);
        if (n.warStartedAt) delete n.warStartedAt[defeated.id];
        n.updateCentroid();
    });
    defeated.atWarWith = defeated.atWarWith.filter(id => !coalition.some(n => n.id === id));
    if (defeated.warStartedAt) coalition.forEach(n => delete defeated.warStartedAt[n.id]);
    defeated.updateCentroid();
    mapDirty = true;

    const totalContribution = [...contributionScores.values()].reduce((sum, score) => sum + score, 0);
    const contributionSummary = coalition
        .map(n => `${n.name} ${((contributionScores.get(n.id) / totalContribution) * 100).toFixed(0)}%`)
        .join('、');
    const result = type === 'PUPPET'
        ? (canKeepRump ? `分割傀儡化（${coalition.length}カ国）` : `分割併合・国家消滅（${coalition.length}カ国）`)
        : `${type === 'ANNEX_BORDER' ? '国境割譲' : '限定割譲'}（${coalition.length}カ国で分配）`;
    log(`講和会議: ${coalition.map(n => n.name).join('、')}が${defeated.name}の戦後処理を合同決定。${result}。戦争貢献度: ${contributionSummary}。`, 'log-war');
    coalition.forEach(n => n.addHistory(`合同講和会議: ${defeated.name}の戦後処理に参加`));
    defeated.addHistory(type === 'PUPPET'
        ? (canKeepRump ? '合同講和会議: 分割され傀儡国となる' : '合同講和会議: 国家消滅・分割併合')
        : '合同講和会議: 領土の一部を割譲');
    coalition.forEach(n => {
        if (n.warContribution) delete n.warContribution[defeated.id];
    });
    if (defeated.warContribution) coalition.forEach(n => delete defeated.warContribution[n.id]);
    return true;
}

function getHueFromColor(colorStr) {
    if (!colorStr) return Math.floor(Math.random() * 360);
    if (colorStr.startsWith('hsl')) {
        const m = colorStr.match(/hsl\(\s*(\d+(?:\.\d+)?)/);
        if (m) return parseFloat(m[1]);
    } else if (colorStr.startsWith('#')) {
        let hex = colorStr.slice(1);
        if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
        if (hex.length === 6) {
            const r = parseInt(hex.substring(0,2), 16) / 255;
            const g = parseInt(hex.substring(2,4), 16) / 255;
            const b = parseInt(hex.substring(4,6), 16) / 255;
            const max = Math.max(r, g, b), min = Math.min(r, g, b);
            let h = 0;
            if (max !== min) {
                const d = max - min;
                switch (max) {
                    case r: h = (g - b) / d + (g < b ? 6 : 0); break;
                    case g: h = (b - r) / d + 2; break;
                    case b: h = (r - g) / d + 4; break;
                }
                h /= 6;
            }
            return h * 360;
        }
    }
    return Math.floor(Math.random() * 360);
}

function isWarmColor(colorStr) {
    const h = getHueFromColor(colorStr);
    return (h <= 60 || h >= 330);
}

function isCoolColor(colorStr) {
    const h = getHueFromColor(colorStr);
    return (h >= 170 && h <= 270);
}

function getWarmColor() {
    const warmHues = [0, 15, 30, 45, 345, 355];
    const h = warmHues[Math.floor(Math.random() * warmHues.length)];
    return `hsl(${h}, 85%, 55%)`;
}

function getCoolColor() {
    const coolHues = [185, 200, 215, 230, 240];
    const h = coolHues[Math.floor(Math.random() * coolHues.length)];
    return `hsl(${h}, 85%, 55%)`;
}

function makePeace(n1, n2) {
    concludePeace(n1, n2, 'DEFAULT');
}

function managePartitionPacts() {
    if (activeScenario === 'GRACEFUL_US' || activeScenario === 'TOTALLER_KRIEG') return;

    // 1. アクティブな協定の監視と状況更新
    partitionPacts.forEach(pact => {
        if (pact.status !== 'ACTIVE') return;
        const inv1 = nations.find(n => n.id === pact.invader1Id);
        const inv2 = nations.find(n => n.id === pact.invader2Id);
        const target = nations.find(n => n.id === pact.targetId);

        if (!inv1 || inv1.isDead || !inv2 || inv2.isDead || !target || target.isDead) {
            pact.status = 'CANCELLED';
            return;
        }

        // 旧セーブデータとの互換性。新しい協定では開戦時の対象領土を記録する。
        if (!pact.initialTargetTiles || pact.initialTargetTiles.length === 0) {
            pact.initialTargetTiles = [...target.tiles];
        }

        // 侵攻国同士が戦争状態になった場合、協定は破棄
        if (inv1.atWarWith.includes(inv2.id)) {
            pact.status = 'CANCELLED';
            log(`秘密協定破棄: ${inv1.name}と${inv2.name}が交戦状態に入ったため、${pact.name}は破棄されました。`, "log-war");
            return;
        }

        // 標的国の領土が失われた場合
        if (target.tiles.length === 0) {
            pact.status = 'FULFILLED';
            return;
        }

        // 片方でも先に講和した場合は、共同侵攻・分割の前提が崩れたので破棄する。
        if (!inv1.atWarWith.includes(target.id) || !inv2.atWarWith.includes(target.id)) {
            pact.status = 'CANCELLED';
            log(`秘密協定破棄: ${pact.name}の共同侵攻条件が失われました。`, "log-war");
            return;
        }

        // 戦力差や安定度だけでは分割しない。実際に両国が対象国へ進軍し、
        // 対象国の領土を一定以上奪った「共同勝利」の後にだけ分割する。
        const jointWarDuration = Math.max(getWarDuration(inv1, target), getWarDuration(inv2, target));
        const initialTargetTiles = pact.initialTargetTiles;
        const inv1Captured = initialTargetTiles.filter(tileIdx => ownerGrid[tileIdx] === inv1.id).length;
        const inv2Captured = initialTargetTiles.filter(tileIdx => ownerGrid[tileIdx] === inv2.id).length;
        const capturedTiles = inv1Captured + inv2Captured;
        const requiredCapturedTiles = Math.max(2, Math.ceil(initialTargetTiles.length * 0.5));
        const hasJointVictory = jointWarDuration >= 3 &&
            inv1Captured >= 1 && inv2Captured >= 1 &&
            capturedTiles >= requiredCapturedTiles &&
            inv1.getMilitaryPower() + inv2.getMilitaryPower() > target.getMilitaryPower();

        if (hasJointVictory) {
            executePartition(pact);
        }
    });

    // 2. 新たな秘密分割協定の結成判定
    if (Math.random() > 0.05) return; // 判定頻度制御

    const livingNations = nations.filter(n => !n.isDead && !n.isPuppet);
    if (livingNations.length < 3) return;

    for (let i = 0; i < livingNations.length; i++) {
        const target = livingNations[i];
        if (target.tiles.length === 0) continue;

        // 既に分割協定の標的になっている場合はスキップ
        if (partitionPacts.some(p => p.status === 'ACTIVE' && p.targetId === target.id)) continue;

        // 標的国に隣接し、標的国と不仲（関係 < 30）な独立国を探索
        const neighborsOfTarget = livingNations.filter(n => 
            n.id !== target.id && 
            isNeighbor(n, target) && 
            (n.relations[target.id] || 0) < 30 &&
            !n.atWarWith.includes(target.id)
        );

        if (neighborsOfTarget.length < 2) continue;

        // 標的国の隣接国の中から、互いに非敵対（関係 >= 0 または 同盟関係）なペアを探す
        for (let j = 0; j < neighborsOfTarget.length; j++) {
            for (let k = j + 1; k < neighborsOfTarget.length; k++) {
                const inv1 = neighborsOfTarget[j];
                const inv2 = neighborsOfTarget[k];

                if (inv1.atWarWith.includes(inv2.id)) continue;
                if ((inv1.relations[inv2.id] || 0) < 0 && !inv1.allies.includes(inv2.id)) continue;

                // 両国とも標的国より軍事力または領土で優位（小規模な国をターゲットにする）
                const tPow = target.getMilitaryPower();
                const inv1Pow = inv1.getMilitaryPower();
                const inv2Pow = inv2.getMilitaryPower();

                const isTargetSmaller = (inv1Pow > tPow * 1.1 || inv1.tiles.length > target.tiles.length * 1.1) &&
                                       (inv2Pow > tPow * 1.1 || inv2.tiles.length > target.tiles.length * 1.1);

                if (!isTargetSmaller) continue;

                // 秘密分割協定の締結
                const isKanji = (inv1.cultureType === 'KANJI' || inv2.cultureType === 'KANJI');
                const pactPlace = allianceCapitalPlace((inv1.gdp || 0) >= (inv2.gdp || 0) ? inv1 : inv2);
                const pactName = isKanji
                    ? `「${pactPlace}秘密協定」`
                    : `「${pactPlace} Secret Pact」`;

                const pact = {
                    id: pactIdCounter++,
                    name: pactName,
                    invader1Id: inv1.id,
                    invader2Id: inv2.id,
                    targetId: target.id,
                    year: year,
                    initialTargetTiles: [...target.tiles],
                    status: 'ACTIVE'
                };

                partitionPacts.push(pact);

                // 共同宣戦布告
                declareWar(inv1, target, true);
                declareWar(inv2, target, true);

                log(`【秘密協定】${inv1.name}と${inv2.name}は${target.name}を分割統治する${pactName}を締結し、共同侵攻を開始しました！`, "log-war");
                inv1.addHistory(`秘密協定締結: ${inv2.name}と共同で${target.name}の分割侵攻を開始 (${pactName})`);
                inv2.addHistory(`秘密協定締結: ${inv1.name}と共同で${target.name}の分割侵攻を開始 (${pactName})`);
                target.addHistory(`秘密協定の標的: ${inv1.name}と${inv2.name}による共同侵攻 (${pactName})`);

                return; // 1ターンにつき最大1つの協定結成
            }
        }
    }
}

function executePartition(pact) {
    if (pact.status !== 'ACTIVE') return;

    const inv1 = nations.find(n => n.id === pact.invader1Id);
    const inv2 = nations.find(n => n.id === pact.invader2Id);
    const target = nations.find(n => n.id === pact.targetId);

    if (!inv1 || inv1.isDead || !inv2 || inv2.isDead || !target || target.isDead) {
        pact.status = 'CANCELLED';
        return;
    }

    const targetTiles = [...target.tiles];
    if (targetTiles.length === 0) {
        pact.status = 'FULFILLED';
        return;
    }

    // 各侵攻国の重心（位置）への距離に基づき領土を二分割 (Voronoi分割)
    let inv1TilesCount = 0;
    let inv2TilesCount = 0;

    targetTiles.forEach(tileIdx => {
        const x = tileIdx % width;
        const y = Math.floor(tileIdx / width);

        const dist1 = (x - inv1.visualCentroid.x) ** 2 + (y - inv1.visualCentroid.y) ** 2;
        const dist2 = (x - inv2.visualCentroid.x) ** 2 + (y - inv2.visualCentroid.y) ** 2;

        if (dist1 <= dist2) {
            ownerGrid[tileIdx] = inv1.id;
            inv1.tiles.push(tileIdx);
            inv1TilesCount++;
        } else {
            ownerGrid[tileIdx] = inv2.id;
            inv2.tiles.push(tileIdx);
            inv2TilesCount++;
        }
    });

    target.tiles = [];

    // 都市の分割所有権の移譲
    target.cities.forEach(city => {
        const cityOwnerId = ownerGrid[city.tileIdx];
        if (cityOwnerId === inv1.id) {
            city.nationId = inv1.id;
            inv1.cities.push(city);
        } else if (cityOwnerId === inv2.id) {
            city.nationId = inv2.id;
            inv2.cities.push(city);
        } else {
            const cx = city.tileIdx % width;
            const cy = Math.floor(city.tileIdx / width);
            const d1 = (cx - inv1.visualCentroid.x) ** 2 + (cy - inv1.visualCentroid.y) ** 2;
            const d2 = (cx - inv2.visualCentroid.x) ** 2 + (cy - inv2.visualCentroid.y) ** 2;
            if (d1 <= d2) {
                ownerGrid[city.tileIdx] = inv1.id;
                city.nationId = inv1.id;
                inv1.cities.push(city);
            } else {
                ownerGrid[city.tileIdx] = inv2.id;
                city.nationId = inv2.id;
                inv2.cities.push(city);
            }
        }
    });
    target.cities = [];

    target.isDead = true;
    target.pop = 0;

    // 戦争状態の解除
    inv1.atWarWith = inv1.atWarWith.filter(id => id !== target.id);
    inv2.atWarWith = inv2.atWarWith.filter(id => id !== target.id);
    if (inv1.warStartedAt) delete inv1.warStartedAt[target.id];
    if (inv2.warStartedAt) delete inv2.warStartedAt[target.id];

    pact.status = 'FULFILLED';

    log(`【領土分割】${inv1.name}と${inv2.name}は${pact.name}に基づき、${target.name}の全領土を分割併合しました！`, "log-war");
    inv1.addHistory(`領土分割完遂: ${pact.name}に基づき${target.name}を分割併合 (+${inv1TilesCount}タイル)`);
    inv2.addHistory(`領土分割完遂: ${pact.name}に基づき${target.name}を分割併合 (+${inv2TilesCount}タイル)`);
    target.addHistory(`国家消滅: ${inv1.name}と${inv2.name}の秘密協定により分割併合される`);

    inv1.updateCentroid();
    inv2.updateCentroid();
}

function manageTheInternational() {
    if (!isSpecialAlliancesEnabled) return;
    if (!isSocialismSprouted) return;

    // 社会主義・共産主義国家を特定
    const socialistNations = nations.filter(n => 
        !n.isDead && 
        (n.sysDetailed === '前衛党独裁' || (n.ecoIdeology && (n.ecoIdeology.includes('計画') || n.ecoIdeology.includes('統制')) && n.sysBroad === '全体主義'))
    );

    // インターナショナル同盟の存在チェック
    let international = alliances.find(a => a.id === internationalAllianceId);

    if (socialistNations.length < 2) {
        // 1カ国以下ならインターナショナルは維持されないため解散
        if (international) {
            international.members.forEach(mId => {
                const m = nations.find(nat => nat.id === mId);
                if (m) {
                    if (m.allianceId === international.id) m.allianceId = -1;
                    m.allies = m.allies.filter(aId => !international.members.includes(aId));
                }
            });
            alliances = alliances.filter(a => a.id !== international.id);
            log(`${international.name}は解散しました。`, "log-info");
            internationalAllianceId = -1;
            internationalVersion++;
        }
        return;
    }

    if (!international) {
        // 新規作成
        const leader = socialistNations.sort((a,b) => b.gdp - a.gdp)[0];
        const name = (internationalVersion === 1) ? "インターナショナル" : `第${internationalVersion}インターナショナル`;
        international = new Alliance(allianceIdCounter++, name, leader.id, "#cc0000"); // Red color
        alliances.push(international);
        internationalAllianceId = international.id;
        leader.allianceId = international.id;
        log(`万国の労働者よ、団結せよ！ 社会主義国家による同盟「${name}」が結成されました。`, "log-war");
        if (!hasShownInternationalModal) {
            hasShownInternationalModal = true;
            showEventModal({
                title: `${name} 結成`,
                category: "国際同盟ブロック",
                icon: "☭",
                description: "「万国の労働者よ、団結せよ！」社会主義・共産主義を掲げる主権国家が結集し、世界革命と相互防衛のための国際同盟を結成しました。",
                details: `主導国: ${leader.name} | 加盟条件: 全体主義・計画統制経済`,
                themeColor: "#ff2a2a",
                themeGlow: "rgba(255, 42, 42, 0.5)",
                themeBg: "rgba(255, 42, 42, 0.15)"
            });
        }
    }

    // 加入漏れの社会主義国を招待
    socialistNations.forEach(n => {
        if (n.allianceId !== international.id) {
            // 他の同盟に入っている場合は脱退してインターナショナル優先（思想的結束）
            if (n.allianceId !== -1) {
                const oldA = alliances.find(a => a.id === n.allianceId);
                if (oldA) {
                    oldA.members = oldA.members.filter(mId => mId !== n.id);
                    if (oldA.members.length <= 1) alliances = alliances.filter(a => a.id !== oldA.id);
                }
            }
            n.allianceId = international.id;
            if (!international.members.includes(n.id)) international.members.push(n.id);
            // 相互に同盟リストを更新
            international.members.forEach(mId => {
                const m = nations.find(nat => nat.id === mId);
                if (m && m.id !== n.id) {
                    if (!m.allies.includes(n.id)) m.allies.push(n.id);
                    if (!n.allies.includes(m.id)) n.allies.push(m.id);
                }
            });
            log(`${n.name}がインターナショナルに加入しました。`, "log-peace");
        }
    });

    // インターナショナル加盟国を暖色系（赤・オレンジ系）に統一
    international.members.forEach(mId => {
        const m = nations.find(nat => nat.id === mId);
        if (m && !isWarmColor(m.color)) {
            m.color = getWarmColor();
        }
    });

    // メンバーのクリーンアップ（死亡した国や社会主義でなくなった国を除外）
    international.members = international.members.filter(mId => {
        const m = nations.find(nat => nat.id === mId);
        return m && !m.isDead && socialistNations.some(sn => sn.id === mId);
    });

    // 生存する社会主義加盟国が2カ国未満になった場合、インターナショナルは解散
    if (international.members.length < 2) {
        international.members.forEach(mId => {
            const m = nations.find(nat => nat.id === mId);
            if (m) {
                m.allianceId = -1;
                m.allies = m.allies.filter(aId => !international.members.includes(aId));
            }
        });
        internationalAllianceId = -1;
        internationalVersion++;
        alliances = alliances.filter(a => a.id !== international.id);
        log(`${international.name}は勢力を失い、解散しました。`, "log-info");
    }
}

function manageAlliedNations() {
    if (!isSpecialAlliancesEnabled) return;
    // インターナショナルが存在し、かつ一定以上の勢力（世界のタイルの20%以上）を持っている場合に結成を検討
    const international = alliances.find(a => a.id === internationalAllianceId);
    if (!international) {
        // インターナショナルがいなければ連合国も解散（目的を失う）
        if (alliedNationsId !== -1) {
            const oldA = alliances.find(a => a.id === alliedNationsId);
            if (oldA) {
                oldA.members.forEach(mId => {
                    const m = nations.find(nat => nat.id === mId);
                    if (m) {
                        m.allianceId = -1;
                        m.allies = [];
                    }
                });
                alliances = alliances.filter(a => a.id !== alliedNationsId);
            }
            alliedNationsId = -1;
        }
        return;
    }

    const totalLandTiles = getLandTileCount();
    let internationalTiles = 0;
    international.members.forEach(mId => {
        const m = nations.find(nat => nat.id === mId);
        if (m) internationalTiles += m.tiles.length;
    });

    const internationalRatio = internationalTiles / totalLandTiles;

    // 非社会主義かつ民主主義の国家を特定
    const democraticNations = nations.filter(n => 
        !n.isDead && !n.isSocialist() && n.sysBroad === '民主主義'
    );

    if (internationalRatio > 0.2 && democraticNations.length >= 2) {
        let alliedNations = alliances.find(a => a.id === alliedNationsId);
        if (!alliedNations) {
            const leader = democraticNations.sort((a,b) => b.gdp - a.gdp)[0];
            alliedNations = new Alliance(allianceIdCounter++, "連合国", leader.id, "#4d91ff"); // Blue color
            alliances.push(alliedNations);
            alliedNationsId = alliedNations.id;
            log(`自由主義の危機！ インターナショナルの拡大に対抗するため、民主主義諸国による同盟「連合国」が結成されました。`, "log-war");
            if (!hasShownAlliedNationsModal) {
                hasShownAlliedNationsModal = true;
                showEventModal({
                    title: "連合国 結成",
                    category: "国際同盟ブロック",
                    icon: "🛡️",
                    description: "インターナショナルの台頭と勢力拡大に対抗するため、世界の自由主義・民主主義国家が一致団結。「連合国」が結成されました。",
                    details: `主導国: ${leader.name} | 加盟条件: 民主主義体制`,
                    themeColor: "#4d91ff",
                    themeGlow: "rgba(77, 145, 255, 0.4)",
                    themeBg: "rgba(77, 145, 255, 0.12)"
                });
            }
        }

        // 加入
        democraticNations.forEach(n => {
            if (n.allianceId !== alliedNations.id) {
                // インターナショナルへの対抗を優先し、既存の同盟から脱退
                if (n.allianceId !== -1) {
                    const oldA = alliances.find(a => a.id === n.allianceId);
                    if (oldA) {
                        oldA.members = oldA.members.filter(mId => mId !== n.id);
                        if (oldA.members.length <= 1) alliances = alliances.filter(a => a.id !== oldA.id);
                    }
                }
                n.allianceId = alliedNations.id;
                if (!alliedNations.members.includes(n.id)) alliedNations.members.push(n.id);
                
                // 相互同盟リスト更新
                alliedNations.members.forEach(mId => {
                    const m = nations.find(nat => nat.id === mId);
                    if (m && m.id !== n.id) {
                        if (!m.allies.includes(n.id)) m.allies.push(n.id);
                        if (!n.allies.includes(m.id)) n.allies.push(m.id);
                    }
                });
                log(`${n.name}が連合国に加入しました。`, "log-peace");
            }
        });

        // 連合国加盟国を寒色系（青・水色系）に統一
        alliedNations.members.forEach(mId => {
            const m = nations.find(nat => nat.id === mId);
            if (m && !isCoolColor(m.color)) {
                m.color = getCoolColor();
            }
        });

        // メンバーのクリーンアップ（死亡した国や民主主義でなくなった国を除外）
        alliedNations.members = alliedNations.members.filter(mId => {
            const m = nations.find(nat => nat.id === mId);
            return m && !m.isDead && democraticNations.some(dn => dn.id === mId);
        });
    } else if (alliedNationsId !== -1) {
        // インターナショナルの脅威が去った、または民主主義国が減った場合は解散
        const oldA = alliances.find(a => a.id === alliedNationsId);
        if (oldA) {
            oldA.members.forEach(mId => {
                const m = nations.find(nat => nat.id === mId);
                if (m) {
                    m.allianceId = -1;
                    m.allies = [];
                }
            });
            alliances = alliances.filter(a => a.id !== alliedNationsId);
            log(`脅威が去り、連合国は解散しました。`, "log-info");
        }
        alliedNationsId = -1;
    }
}

function battle(attacker, defender) {
    // 攻撃側のパワー vs 防御側のパワー + 地形ボーナス
    const atkPow = attacker.getMilitaryPower() * (0.8 + Math.random()*0.4);
    const isHomeIslandDefense = isDefensiveNation(defender)
        && hasForeignTerritoryOnHomeIsland(defender, attacker);
    const defenseBonus = isHomeIslandDefense ? 2.5 : 1;
    const defPow = defender.getMilitaryPower() * defenseBonus * (0.8 + Math.random()*0.4);

    // どちらかが領土を奪う
    // 攻撃側が圧倒的に強い場合
    if (atkPow > defPow * 1.5) {
        // 圧倒的勝利: 3タイル奪う
        recordWarContribution(attacker, defender, 3);
        stealTerritory(attacker, defender);
        stealTerritory(attacker, defender);
        stealTerritory(attacker, defender);
        defender.soldiers = Math.max(0, Math.floor(defender.soldiers * 0.9));
    } else if (atkPow > defPow * 1.1) {
        recordWarContribution(attacker, defender, 2);
        stealTerritory(attacker, defender);
        // 敗者は兵を失う
        defender.soldiers = Math.max(0, Math.floor(defender.soldiers * 0.95));
    } else {
        // 攻撃失敗、兵を失う
        recordWarContribution(defender, attacker, 2);
        recordWarContribution(attacker, defender, 0.5);
        attacker.soldiers = Math.max(0, Math.floor(attacker.soldiers * 0.98));
        recordDefensiveVictory(defender, attacker);
    }
}

function recordDefensiveVictory(defender, attacker) {
    if (!isDefensiveNation(defender) || !defender.atWarWith.includes(attacker.id)) return;
    defender.defensiveWins = defender.defensiveWins || {};
    defender.defensiveWins[attacker.id] = (defender.defensiveWins[attacker.id] || 0) + 1;
    recordWarContribution(defender, attacker, 1);
    const wins = defender.defensiveWins[attacker.id];
    if (wins >= 3) {
        log(`${defender.name}は${attacker.name}の侵攻を${wins}度退け、白紙講和を提案しました。`, "log-peace");
        concludePeace(defender, attacker, 'WHITE_PEACE');
        delete defender.defensiveWins[attacker.id];
        delete attacker.defensiveWins?.[defender.id];
    }
}

function navalLanding(attacker, defender) {
    if (!attacker.isCoastal() || !defender.isCoastal()) return;
    if (attacker.ships < 20) return; // ある程度の海軍力が必要

    const atkNaval = attacker.getNavalPower() * (0.8 + Math.random()*0.4);
    const defNaval = defender.getNavalPower() * (0.8 + Math.random()*0.4) * (isDefensiveNation(defender) ? 5 : 1);

    if (atkNaval > defNaval) {
        // 上陸成功: 敵の海岸タイルを1つ奪う
        recordWarContribution(attacker, defender, 2.5);
        stealCoastalTerritory(attacker, defender);
        attacker.ships = Math.max(0, Math.floor(attacker.ships * 0.95)); // 消耗
    } else {
        // 上陸失敗: 海軍力消耗
        recordWarContribution(defender, attacker, 1.5);
        attacker.ships = Math.max(0, Math.floor(attacker.ships * 0.8));
        recordDefensiveVictory(defender, attacker);
    }
}

function stealCoastalTerritory(winner, loser) {
    // 1. 沿岸都市の奪取を優先
    const coastalCities = loser.cities.filter(city => {
        const cx = city.tileIdx % width;
        const cy = Math.floor(city.tileIdx / width);
        let isCoast = false;
        [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
            let nx=cx+dx, ny=cy+dy;
            if(nx>=0 && nx<width && ny>=0 && ny<height && grid[ny*width+nx] === 0) isCoast = true;
        });
        return isCoast;
    });

    if (coastalCities.length > 0 && Math.random() < 0.5) {
        const targetCity = coastalCities[Math.floor(Math.random() * coastalCities.length)];
        const cx = targetCity.tileIdx % width;
        const cy = Math.floor(targetCity.tileIdx / width);
        const radius = 4;
        
        for (let dy = -radius; dy <= radius; dy++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const nx = cx + dx;
                const ny = cy + dy;
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                    const idx = ny * width + nx;
                    if (ownerGrid[idx] === loser.id) {
                        ownerGrid[idx] = winner.id;
                        winner.tiles.push(idx);
                        loser.tiles = loser.tiles.filter(t => t !== idx);
                    }
                }
            }
        }
        targetCity.nationId = winner.id;
        winner.cities.push(targetCity);
        loser.cities = loser.cities.filter(c => c !== targetCity);
        loser.stability -= 15;
        log(`海軍作戦: ${winner.name}が${loser.name}の沿岸都市「${targetCity.name}」を占拠しました！`, "log-war");
        return;
    }

    // 2. 失敗した場合は通常の沿岸タイルを奪う
    for(let i=0; i<100; i++) {
        let tile = loser.tiles[Math.floor(Math.random() * loser.tiles.length)];
        let cx = tile % width;
        let cy = Math.floor(tile / width);
        
        let isCoast = false;
        [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
            let nx=cx+dx, ny=cy+dy;
            if(nx>=0 && nx<width && ny>=0 && ny<height) {
                if(grid[ny*width+nx] === 0) isCoast = true;
            }
        });

        if (isCoast) {
            ownerGrid[tile] = winner.id;
            winner.tiles.push(tile);
            loser.tiles = loser.tiles.filter(t => t !== tile);
            loser.stability -= 5;
            log(`海軍作戦: ${winner.name}が${loser.name}への上陸作戦に成功しました！`, "log-war");
            return;
        }
    }
}

function stealTerritory(winner, loser) {
    // 敗者の領土のうち、勝者と接しているタイルを1つ奪う
    // 計算量削減のため、ランダムサンプリングで境界を探す
    for(let i=0; i<20; i++) {
        let tile = winner.tiles[Math.floor(Math.random() * winner.tiles.length)];
        let cx = tile % width;
        let cy = Math.floor(tile / width);
        
        let targetIdx = -1;
        // 隣接する敗者タイルを探す
        [[0,1],[0,-1],[1,0],[-1,0]].forEach(([dx, dy]) => {
            let nx=cx+dx, ny=cy+dy;
            if(nx>=0 && nx<width && ny>=0 && ny<height) {
                let idx = ny*width+nx;
                if(ownerGrid[idx] === loser.id) targetIdx = idx;
            }
        });

        if (targetIdx !== -1) {
            // 地形による進軍速度の変動
            const terrain = grid[targetIdx];
            let difficulty = 1;
            if (terrain === 2) difficulty = 20; // 山岳: 1/20の確率
            if (terrain === 3) difficulty = 2; // 河川: 1/2の確率
            if (terrain === 4) difficulty = 6; // 大河: 1/6の確率
            
            if (Math.random() > (1 / difficulty)) return; // 失敗（進軍停止）

            // 領土移動処理
            ownerGrid[targetIdx] = winner.id;
            winner.tiles.push(targetIdx);
            loser.tiles = loser.tiles.filter(t => t !== targetIdx);

            loser.stability -= 5;

            // Aggressive Expansion: 他国との関係悪化
            nations.forEach(other => {
                if (other.id !== winner.id && !other.isDead) {
                    if (winner.relations[other.id] !== undefined) {
                        winner.relations[other.id] -= 1; // 小さな蓄積
                    }
                }
            });
            worldTension = Math.min(100, worldTension + 0.1);

            return; // 1ターン1タイルのみ
        }
    }
}


/**
 * 神の介入（停滞打破用）。国家パネルから選択国へ直接作用する。
 * 既存メカニクス（都市反乱・政変の派閥判定・独立宣言等）を使い、
 * ログと国家履歴に残す。
 */
function syncInterventionButtons(n) {
    const set = (id, disabled, title) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = !!disabled;
        el.style.opacity = disabled ? '0.45' : '';
        if (title) el.title = title;
    };
    const dead = !n || n.isDead;
    set('btn-intervene-civil-war', dead || n.cities.length < 2 || activeScenario === 'TOTALLER_KRIEG',
        n && n.cities.length < 2 ? '都市が2つ以上必要' : '不満の高い地方都市が蜂起して内戦になる');
    set('btn-intervene-paranoia', dead || n.leaderParanoia,
        n && n.leaderParanoia ? '既にパラノイア（指導者交代まで）' : '指導者が猜疑的になり外交・安定が悪化する（交代まで）');
    set('btn-intervene-coup', dead, '派閥の力関係で決まる政変を即時起こす');
    set('btn-intervene-crisis', dead, 'GDP・安定度・支持率が大きく落ちる');
    set('btn-intervene-assassinate', dead, '指導者が暗殺され後継者が立つ。安定度が落ちる');
    set('btn-intervene-liberate', dead || !n.isPuppet,
        n && n.isPuppet ? '傀儡国を宗主国から独立させる' : '傀儡国ではない');
}

function interveneSelectedNation(kind) {
    const n = nations.find(nat => nat.id === selectedNationId);
    if (!n || n.isDead) return;
    ensurePoliticalState(n);

    if (kind === 'civil-war') {
        if (activeScenario === 'TOTALLER_KRIEG' || n.cities.length < 2) return;
        // 首都を除く不満の高い都市を、全体の約1/3まで蜂起させる（即時発火）。
        const candidates = n.cities.slice(1).sort((a, b) => (b.unrest || 0) - (a.unrest || 0));
        const count = Math.max(1, Math.floor(n.cities.length / 3));
        const rebelling = candidates.slice(0, Math.min(count, candidates.length));
        const before = nations.length;
        log(`神の介入: ${n.name}で内戦の火種がまかれました。`, "log-war");
        n.addHistory(`神の介入: 内戦を起こされる`);
        triggerCityRebellion(n, rebelling);
        if (nations.length === before) {
            // 蜂起が成立しなかった場合は不満だけ高める。
            n.stability = clamp(n.stability - 15, 0, 100);
            rebelling.forEach(c => { c.unrest = 100; });
            n.rebellionCooldown = 0;
            log(`${n.name}では蜂起は不発に終わりましたが、地方の不満が極限まで高まりました。`, "log-war");
        }
    } else if (kind === 'paranoia') {
        if (n.leaderParanoia) return;
        n.leaderParanoia = true;
        // 即時にも関係を少し悪化させる（宗主国・傀儡関係は除く）。
        nations.forEach(other => {
            if (other.isDead || other.id === n.id) return;
            if ((n.isPuppet && n.masterId === other.id) || (other.isPuppet && other.masterId === n.id)) return;
            if (n.relations[other.id] !== undefined) n.relations[other.id] = clamp(n.relations[other.id] - 10, -100, 100);
        });
        log(`神の介入: ${n.name}の指導者${n.leader}はパラノイアに陥り、周囲を敵と疑い始めました。`, "log-war");
        n.addHistory(`神の介入: 指導者${n.leader}がパラノイアに`);
    } else if (kind === 'coup') {
        const oldName = n.name;
        const oldGov = n.sysDetailed;
        // 自然発生の政変と同じく、行き先は国内派閥で決まる。
        let nextDetailed, nextSovereign;
        if (isDemocracyAwakened && n.factions.reform >= 32 && Math.random() < 0.55) {
            nextDetailed = '臨時政府'; nextSovereign = '国民';
        } else if (n.tech < 2 && n.factions.conservative >= 38 && Math.random() < 0.4) {
            nextDetailed = '貴族寡頭制'; nextSovereign = '貴族議会';
        } else if (n.tech >= 2 && Math.random() < 0.22) {
            nextDetailed = '一党優位制'; nextSovereign = '党';
        } else if (n.factions.military >= 32 || Math.random() > 0.5) {
            nextDetailed = '軍事評議会制'; nextSovereign = '軍部';
        } else {
            nextDetailed = '個人独裁制'; nextSovereign = '独裁者';
        }
        applyRegimeChange(n, '権威主義', nextDetailed, nextSovereign,
            { stabilityDelta: -30, legitimacyDelta: -18 });
        log(`神の介入: ${oldName}で政変が発生！ ${oldGov}から${n.sysDetailed}へ体制が変わり、${n.name}となりました。`, "log-war");
        n.addHistory(`神の介入: 政変 ${oldGov} -> ${n.sysDetailed} (${oldName} -> ${n.name})`);
        settleWarsAfterCoup(n);
    } else if (kind === 'crisis') {
        const gdpBefore = n.gdp;
        n.gdp = Math.max(1, Math.floor(n.gdp * 0.7));
        n.stability = clamp(n.stability - 20, 0, 100);
        n.regimeSupport = clamp(n.regimeSupport - 15, 0, 100);
        n.legitimacy = clamp(n.legitimacy - 10, 0, 100);
        n.factions = normalizeFactions({ ...n.factions, populace: n.factions.populace + 8, reform: n.factions.reform + 4 }, n);
        log(`神の介入: ${n.name}を経済危機が襲いました。GDP ${formatNum(gdpBefore)} -> ${formatNum(n.gdp)}、安定度-20。`, "log-war");
        n.addHistory(`神の介入: 経済危機 (GDP ${formatNum(gdpBefore)} -> ${formatNum(n.gdp)})`);
    } else if (kind === 'assassinate') {
        const oldLeader = n.leader;
        n.leader = n.generateLeaderName();
        n.leaderSince = year;
        n.leaderParanoia = false;
        if ((n.sysDetailed.includes('君主') || n.sovereign === '君主')) n.dynastyGeneration++;
        if (n.sysBroad === '民主主義' && n.parties && n.parties.length > 0) {
            const largest = n.parties.reduce((a, b) => a.support > b.support ? a : b);
            n.leaderParty = largest.name;
        }
        n.stability = clamp(n.stability - 15, 0, 100);
        n.legitimacy = clamp(n.legitimacy - 8, 0, 100);
        log(`神の介入: ${n.name}の指導者${oldLeader}が暗殺され、${n.leader}が後継者となりました。(安定度: -15)`, "log-war");
        n.addHistory(`神の介入: 指導者暗殺 ${oldLeader} -> ${n.leader}`);
        // 継承リスクの高い大国では、暗殺が内戦の引き金になり得る。
        const profile = getRegimeProfile(n);
        if (profile.succession >= 0.75 && n.stability < 45 && n.tiles.length >= 25
            && n.cities.length >= 2 && activeScenario !== 'TOTALLER_KRIEG'
            && Math.random() < profile.succession * 0.35) {
            triggerSuccessionCivilWar(n);
        }
    } else if (kind === 'liberate') {
        if (!n.isPuppet) return;
        n.addHistory(`神の介入: 傀儡から解放される`);
        declareIndependence(n);
    } else {
        return;
    }
    updateNationPanel();
    mapDirty = true;
    renderRevision++;
}

/**
 * UI & Utility
 */
function updateNationPanel() {
    if (selectedNationId === -1) return;
    const n = nations.find(nat => nat.id === selectedNationId);
    if (!n) return;

    document.getElementById('n-name').innerText = n.name + (n.isDead ? " (滅亡)" : "");
    document.getElementById('n-name').style.color = safeColor(n.color, '#ccc');
    document.getElementById('n-leader').innerText = n.leader
        + (n.leaderParanoia ? '（パラノイア）' : '')
        + (leaderTraitOf(n) ? `（${leaderTraitOf(n).label}）` : '');
    syncInterventionButtons(n);
    
    document.getElementById('n-eco').innerText = n.ecoIdeology || '-';
    document.getElementById('n-sys-broad').innerText = n.sysBroad || '-';
    document.getElementById('n-gov').innerText = n.sysDetailed || n.govType;
    document.getElementById('n-struct').innerText = n.stateStruct || '-';
    document.getElementById('n-sov').innerText = n.sovereign || '-';

    document.getElementById('n-religion').innerText = n.religion;
    document.getElementById('n-culture').innerText = (n.cultureType === 'KANJI' ? '漢字文化圏' : 'アルファベット文化圏');
    document.getElementById('n-tech').innerText = TECH_LEVELS[n.tech];

    let allianceText = "なし";
    if (n.allianceId !== -1) {
        const alliance = alliances.find(a => a.id === n.allianceId);
        if (alliance) {
            const abbr = allianceAbbreviation(alliance.name);
            allianceText = abbr !== alliance.name ? `${alliance.name}（${abbr}）` : alliance.name;
        }
    }
    document.getElementById('n-alliance').innerText = allianceText;

    let orgsText = "なし";
    if (n.organizationIds.length > 0) {
        const myOrgs = organizations.filter(o => n.organizationIds.includes(o.id));
        orgsText = myOrgs.map(o => o.name).join(", ");
    }
    document.getElementById('n-orgs').innerText = orgsText;

    document.getElementById('n-stability').innerText = Math.floor(n.stability) + "%";
    document.getElementById('n-governance').innerText = Math.floor(n.governance);
    ensurePoliticalState(n);
    document.getElementById('n-support').innerText =
        Math.floor(n.regimeSupport) + "% / 正統性 " + Math.floor(n.legitimacy) + "%";
    const factionLabels = { reform: '改革派', conservative: '保守派', military: '軍部', populace: '民衆' };
    document.getElementById('n-factions').innerText = Object.entries(n.factions)
        .sort((a, b) => b[1] - a[1])
        .map(([key, v]) => `${factionLabels[key]}${Math.round(v)}`).join(' / ');
    const tenureYears = Math.max(0, year - n.leaderSince);
    document.getElementById('n-tenure').innerText = tenureYears + "年"
        + (n.leaderParty ? ` (${n.leaderParty})` : "")
        + ((n.sysDetailed.includes('君主') || n.sovereign === '君主')
            ? ` / 王朝${n.dynastyGeneration}代目` : "");
    
    document.getElementById('n-gdp').innerText = formatNum(n.gdp);
    document.getElementById('bar-gdp').style.width = Math.min(100, n.gdp / 1000) + "%";
    
    document.getElementById('n-pop').innerText = formatNum(n.pop);
    document.getElementById('bar-pop').style.width = Math.min(100, n.pop / 50000) + "%";
    
    document.getElementById('n-mil').innerText = formatNum(n.soldiers);
    document.getElementById('bar-mil').style.width = Math.min(100, n.soldiers / 5000) + "%";
    
    document.getElementById('n-ind').innerText = n.industry;
    document.getElementById('n-tanks').innerText = n.tanks;
    document.getElementById('n-ships').innerText = n.ships;
    document.getElementById('n-qual').innerText = n.soldierQuality.toFixed(2);
    renderPolicyTree(n);

    // Domestic Politics Display
    let politicsDiv = document.getElementById('us-politics-section');
    
    // If no parties, remove if exists
    if (!n.parties || n.parties.length === 0) {
        if (politicsDiv) politicsDiv.remove();
    } else {
        // If exists, update content. If not, create.
        if (!politicsDiv) {
            politicsDiv = document.createElement('div');
            politicsDiv.id = 'us-politics-section';
            politicsDiv.style.marginTop = '15px';
            politicsDiv.style.borderTop = '1px solid #555';
            politicsDiv.style.paddingTop = '10px';
            
            // Structure (create static elements once)
            politicsDiv.innerHTML = `
                <h3>国内政治状況</h3>
                <div id="pol-pres-info"></div>
                <h4 style="margin:5px 0; color:#ccc; font-size:0.9em;">議席分布 (全${escapeHtml(n.parliamentSize)}席)</h4>
                <canvas id="parliament-chart" width="280" height="100" style="background:#222; margin-bottom:5px; border-radius:4px;"></canvas>
                <div id="pol-party-list" style="margin-top:10px;"></div>
                <div id="pol-history-section" style="display:none;">
                    <h4 style="margin:10px 0 5px 0; color:#ccc; font-size:0.9em;">支持率推移 (過去100年)</h4>
                    <canvas id="support-trend-chart" width="280" height="100" style="background:#222; border:1px solid #444; border-radius:4px;"></canvas>
                </div>
            `;
            const historyBtn = document.getElementById('btn-history');
            if (historyBtn) {
                document.getElementById('nation-panel').insertBefore(politicsDiv, historyBtn);
            } else {
                 document.getElementById('nation-panel').appendChild(politicsDiv);
            }
        }

        // Show/Hide History Section
        const histSection = document.getElementById('pol-history-section');
        if (histSection) {
            histSection.style.display = (n.supportHistory && n.supportHistory.length > 1) ? 'block' : 'none';
        }

        // Update dynamic content
        // President Info
        const info = document.getElementById('pol-pres-info');
        if (info) {
            if (n.president) {
                 const approvalColor = n.president.approval >= 60 ? '#2ecc71' : (n.president.approval < 40 ? '#e74c3c' : '#f1c40f');
                 const govStatus = n.isDividedGovernment ? '<span style="color:#e74c3c">ねじれ (Divided)</span>' : '<span style="color:#2ecc71">安定多数 (Unified)</span>';
                 
                 info.innerHTML = `
                    <div class="stat-row"><span>大統領:</span> <span style="font-weight:bold;">${escapeHtml(n.president.name)}</span> (${escapeHtml(n.president.party)})</div>
                    <div class="stat-row"><span>支持率:</span> <span style="color:${approvalColor}; font-weight:bold;">${n.president.approval.toFixed(1)}%</span></div>
                    <div class="stat-row"><span>任期:</span> <span>${escapeHtml(n.president.term)}期目</span></div>
                    <div class="stat-row"><span>議会状況:</span> <span>${govStatus}</span></div>
                    <div class="stat-row"><span>次期選挙:</span> <span>${escapeHtml(n.electionYear)}年 (中間: ${escapeHtml(n.midtermYear)}年)</span></div>
                 `;
            } else {
                 // Standard Democracy
                 const systemName = n.partySystem === 'TWO_PARTY' ? '二大政党制' : '多党制';
                 info.innerHTML = `
                    <div class="stat-row"><span>指導者:</span> <span style="font-weight:bold;">${escapeHtml(n.leader)}</span></div>
                    <div class="stat-row"><span>政党制:</span> <span>${escapeHtml(systemName)}</span></div>
                 `;
            }
        }

        // Party List
        const list = document.getElementById('pol-party-list');
        if (list) {
            let html = '';
            n.parties.forEach(p => {
                html += `<div style="font-size:0.8em; margin-bottom:2px; display:flex; align-items:center;">
                    <span style="display:inline-block; width:10px; height:10px; background:${safeColor(p.color)}; margin-right:5px; border-radius:50%;"></span>
                    <span style="color:${safeColor(p.color)}; font-weight:bold; flex:1;">${escapeHtml(p.name)}</span>
                    <span style="margin-right:10px;">${escapeHtml(p.seats)}席</span>
                    <span>${p.support.toFixed(1)}%</span>
                </div>`;
            });
            list.innerHTML = html;
        }
    }

    if (n.parties && n.parties.length > 0) {

        // Draw Parliament Chart
        const pCanvas = document.getElementById('parliament-chart');
        if (pCanvas) {
            const pCtx = pCanvas.getContext('2d');
            let startAngle = Math.PI;
            // Draw half donut
            const total = n.parliamentSize;
            let cx = pCanvas.width / 2;
            let cy = pCanvas.height - 10;
            let r = 80;
            
            n.parties.forEach(p => {
                let slice = (p.seats / total) * Math.PI;
                pCtx.beginPath();
                pCtx.arc(cx, cy, r, startAngle, startAngle + slice);
                pCtx.arc(cx, cy, r - 30, startAngle + slice, startAngle, true);
                pCtx.fillStyle = p.color;
                pCtx.fill();
                startAngle += slice;
            });
        }

        // Draw Support Trend Chart
        const tCanvas = document.getElementById('support-trend-chart');
        if (tCanvas && n.supportHistory.length > 1) {
            const tCtx = tCanvas.getContext('2d');
            const history = n.supportHistory;
            const w = tCanvas.width;
            const h = tCanvas.height;
            const padding = 10;
            const drawW = w - padding*2;
            const drawH = h - padding*2;
            
            // Grid lines
            tCtx.strokeStyle = "#444";
            tCtx.lineWidth = 1;
            tCtx.beginPath();
            tCtx.moveTo(padding, padding);
            tCtx.lineTo(padding, h-padding);
            tCtx.lineTo(w-padding, h-padding);
            tCtx.stroke();
            
            n.parties.forEach(p => {
                tCtx.strokeStyle = p.color;
                tCtx.lineWidth = 2;
                tCtx.beginPath();
                
                history.forEach((entry, idx) => {
                    const partyData = entry.parties.find(pd => pd.name === p.name);
                    if (partyData) {
                        const x = padding + (idx / (history.length - 1)) * drawW;
                        const y = h - padding - (partyData.support / 100) * drawH;
                        if (idx === 0) tCtx.moveTo(x, y);
                        else tCtx.lineTo(x, y);
                    }
                });
                tCtx.stroke();
            });
        }
    }
}

function renderPolicyTree(n) {
    const panel = document.getElementById('policy-tree-panel');
    if (!panel || !n.policyTree) return;
    const history = n.policyTree.branchHistory || [];
    const completed = new Set(n.policyTree.completed || []);
    const current = n.policyTree.nodes.find(node => node.id === n.policyTree.currentNodeId);
    let html = `<div style="font-size:0.8em;color:var(--text-secondary);margin-bottom:8px;">現在: <strong style="color:#fff;">${escapeHtml(n.policyTree.activeTitle)}</strong><br>次の判断: 第${escapeHtml(n.policyTree.nextDecisionYear)}年</div>`;
    if (history.length) {
        html += history.map(item => `<div style="padding:5px 7px;margin:4px 0;background:rgba(57,255,20,0.08);border-left:3px solid #39ff14;font-size:0.78em;">✓ Y${escapeHtml(item.year)} ${escapeHtml(item.title)}</div>`).join('');
    }
    if (current && current.choices) {
        html += `<div style="margin-top:8px;font-size:0.8em;color:#00f0ff;">次の分岐候補</div>`;
        html += current.choices.map(choice => {
            const selected = completed.has(choice.id);
            return `<div style="padding:6px 7px;margin:4px 0;border:1px solid ${selected ? '#39ff14' : 'rgba(255,255,255,0.1)'};border-radius:4px;opacity:${selected ? 0.65 : 1};"><div style="font-size:0.82em;font-weight:bold;">${escapeHtml(choice.icon || '◇')} ${escapeHtml(choice.title)}</div><div style="font-size:0.72em;color:var(--text-secondary);">${escapeHtml(choice.desc)}</div></div>`;
        }).join('');
    }
    panel.innerHTML = html;
}

let logElementCache = null;
function log(msg, className) {
    if (!logElementCache) logElementCache = document.getElementById('log');
    const logEl = logElementCache;
    const line = document.createElement('div');
    line.innerText = `[Y${year}] ${msg}`;
    if (className) line.className = className;
    logEl.prepend(line);
    if (logEl.children.length > 50) logEl.lastChild.remove();
}

function formatNum(num) {
    if (num >= 100000000) return (num/100000000).toFixed(1) + "億";
    if (num >= 10000) return (num/10000).toFixed(1) + "万";
    return Math.floor(num);
}

function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
}

function drawStar(cx, cy, spikes, outerRadius, innerRadius, color) {
    let rot = Math.PI / 2 * 3;
    let x = cx;
    let y = cy;
    let step = Math.PI / spikes;

    ctx.beginPath();
    ctx.moveTo(cx, cy - outerRadius)
    for (let i = 0; i < spikes; i++) {
        x = cx + Math.cos(rot) * outerRadius;
        y = cy + Math.sin(rot) * outerRadius;
        ctx.lineTo(x, y)
        rot += step

        x = cx + Math.cos(rot) * innerRadius;
        y = cy + Math.sin(rot) * innerRadius;
        ctx.lineTo(x, y)
        rot += step
    }
    ctx.lineTo(cx, cy - outerRadius)
    ctx.closePath();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'black';
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill();
}

function saveGame() {
    // 国家系譜はセーブ容量を大きくするため、ゲーム内では保持するが永続化しない。
    const nationsForSave = nations.map(({ history, ...nation }) => nation);
    const saveData = {
        version: 2,
        width, height,
        currentScenario, activeScenario,
        grid, elevationGrid, climateGrid, militaryGrid, ownerGrid,
        nations: nationsForSave, nationIdCounter,
        alliances, allianceIdCounter,
        organizations, orgIdCounter,
        year, worldTension,
        hasExperiencedHighWorldTension, isUnitedNationsEstablished,
        hegemonId, hegemonStatus, highTensionDuration,
        isDemocracyAwakened, isSocialismSprouted,
        isDemocracyDefeated, isSocialismDefeated,
        hasHadDemocracy, hasHadSocialism,
        isWorldUnified,
        internationalAllianceId, internationalVersion, hasShownInternationalModal,
        alliedNationsId, hasShownAlliedNationsModal,
        isSpecialAlliancesEnabled, isEventModalEnabled,
        isIslandDefenseEnabled, isIsolationismEnabled,
        isFixedProperNamesEnabled, fixedProperNamePool, fixedProperNamePlaces,
        isLabelCameraFollowEnabled,
        regionNameMemory,
        cityNameMemory,
        nameInheritanceLevel,
        mapRotationDeg,
        frameCounter, simSpeed,
        concertDuration,
        concertMembers,
        partitionPacts,
        pactIdCounter,
        worldSeed,
        worldStats
    };
    
    const blob = new Blob([JSON.stringify(saveData)], {type: 'application/octet-stream'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `terl_save_Y${year}.terl`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    log("ゲームをセーブしました。", "log-info");
}

// ---- セーブデータ (.terl) の検証・サニタイズ ----
// .terl は任意のJSONになり得るため、読込時に型を揃えてから使う。
// 旧セーブに無いフィールドはデフォルト値で補い、互換性を保つ。
function normalizeHistoryEntries(value, limit = HISTORY_LIMIT) {
    if (!Array.isArray(value)) return [];
    return value
        .filter(h => h && typeof h === 'object')
        .slice(-limit)
        .map(h => ({
            year: toFiniteNumber(h.year, 0),
            event: toSafeString(h.event, '', 500)
        }));
}

function normalizeIdArray(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter(v => Number.isInteger(v)))];
}

function normalizeNumberRecord(value) {
    const record = {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) return record;
    for (const [key, v] of Object.entries(value)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        if (Number.isFinite(v)) record[key] = v;
    }
    return record;
}

function normalizeCentroid(value) {
    return {
        x: toFiniteNumber(value && value.x, 0),
        y: toFiniteNumber(value && value.y, 0)
    };
}

function sanitizePolicyTree(n) {
    const tree = n.policyTree;
    const isValidNode = node => node && typeof node === 'object'
        && typeof node.id === 'string'
        && Array.isArray(node.choices)
        && node.choices.every(c => c && typeof c === 'object');
    if (!tree || typeof tree !== 'object' || !Array.isArray(tree.nodes)
        || tree.nodes.length === 0 || tree.nodes.length > 50
        || !tree.nodes.every(isValidNode)) {
        n.policyTree = generatePolicyTree(n);
        return;
    }
    tree.nodes.forEach(node => {
        node.title = toSafeString(node.title, '', 200);
        node.desc = toSafeString(node.desc, '', 500);
        node.theme = toSafeString(node.theme, '', 100);
        node.choices = node.choices.slice(0, 20).map(choice => ({
            ...choice,
            id: toSafeString(choice.id, '', 100),
            title: toSafeString(choice.title, '', 200),
            desc: toSafeString(choice.desc, '', 500),
            next: toSafeString(choice.next, '', 200),
            theme: toSafeString(choice.theme, '', 100),
            icon: toSafeString(choice.icon, '◇', 10),
            effects: normalizeNumberRecord(choice.effects),
            tags: Array.isArray(choice.tags)
                ? choice.tags.filter(t => typeof t === 'string').slice(0, 20) : []
        }));
    });
    tree.completed = Array.isArray(tree.completed)
        ? tree.completed.filter(v => typeof v === 'string').slice(0, 100) : [];
    tree.branchHistory = (Array.isArray(tree.branchHistory) ? tree.branchHistory : [])
        .filter(h => h && typeof h === 'object')
        .slice(-SUPPORT_HISTORY_LIMIT)
        .map(h => ({
            year: toFiniteNumber(h.year, 0),
            title: toSafeString(h.title, '', 200),
            theme: toSafeString(h.theme, '', 100)
        }));
    tree.activeTitle = toSafeString(tree.activeTitle, '初期方針', 200);
    tree.currentNodeId = toSafeString(tree.currentNodeId, 'root', 100);
    tree.repeatNodeId = toSafeString(tree.repeatNodeId, '', 100);
    tree.nextDecisionYear = toFiniteNumber(tree.nextDecisionYear, year + 10);
}

function sanitizeLoadedNation(n, mapLength) {
    n.color = safeColor(n.color);
    n.baseName = toSafeString(n.baseName, toSafeString(n.name, '不明'));
    n.name = toSafeString(n.name, n.baseName);
    n.leader = toSafeString(n.leader, '-');
    n.religion = toSafeString(n.religion, '-');
    n.cultureType = n.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET';
    n.sysBroad = toSafeString(n.sysBroad, '権威主義', 100);
    n.sysDetailed = toSafeString(n.sysDetailed, toSafeString(n.govType, '絶対君主制', 100), 100);
    n.govType = toSafeString(n.govType, n.sysDetailed, 100);
    n.sovereign = toSafeString(n.sovereign, '-', 100);
    n.stateStruct = toSafeString(n.stateStruct, '単一国家', 100);
    n.ecoIdeology = toSafeString(n.ecoIdeology, '-', 100);
    n.parentName = typeof n.parentName === 'string' ? n.parentName.slice(0, 200) : '';
    n.aiDoctrine = toSafeString(n.aiDoctrine, 'BALANCED', 50);
    n.leaderTrait = LEADER_TRAITS[n.leaderTrait] ? n.leaderTrait : null;
    n.leaderParanoia = n.leaderParanoia === true;
    n.personality = normalizePersonality(
        (n.personality && typeof n.personality === 'object' && !Array.isArray(n.personality))
            ? n.personality : null, n);
    n.budgetAllocation = normalizeBudgetAllocation(
        (n.budgetAllocation && typeof n.budgetAllocation === 'object' && !Array.isArray(n.budgetAllocation))
            ? n.budgetAllocation : null);
    n.budgetReviewYear = toFiniteNumber(n.budgetReviewYear, 0);
    n.researchPoints = Math.max(0, toFiniteNumber(n.researchPoints, 0));
    n.puppetAutonomy = clamp(toFiniteNumber(n.puppetAutonomy, 30), 0, 100);
    n.puppetDiscontent = clamp(toFiniteNumber(n.puppetDiscontent, 25), 0, 100);
    // 政治状態（旧セーブに無ければ政体から補完。未知の詳細政体は
    // 大枠の代表政体へ写像し、革命政府・臨時政府はそのまま残す）
    if (!REGIME_PROFILES[n.sysDetailed]) {
        n.sysDetailed = n.sysBroad === '民主主義' ? '議院内閣制'
            : n.sysBroad === '全体主義' ? '一党独裁制' : '絶対君主制';
        n.govType = n.sysDetailed;
    }
    n.legitimacy = clamp(toFiniteNumber(n.legitimacy, 45 + getRegimeProfile(n).gov * 0.4), 0, 100);
    n.regimeSupport = clamp(toFiniteNumber(n.regimeSupport, 40 + getRegimeProfile(n).gov * 0.3), 0, 100);
    n.regimeSince = Math.max(0, toFiniteNumber(n.regimeSince, 0));
    n.leaderSince = Math.max(0, toFiniteNumber(n.leaderSince, 0));
    n.dynastyGeneration = Math.max(1, Math.floor(toFiniteNumber(n.dynastyGeneration, 1)));
    n.leaderParty = toSafeString(n.leaderParty, '', 100);
    n.factions = normalizeFactions(
        (n.factions && typeof n.factions === 'object' && !Array.isArray(n.factions))
            ? {
                reform: toFiniteNumber(n.factions.reform, NaN),
                conservative: toFiniteNumber(n.factions.conservative, NaN),
                military: toFiniteNumber(n.factions.military, NaN),
                populace: toFiniteNumber(n.factions.populace, NaN)
            } : null, n);
    n.partySystem = n.partySystem === 'TWO_PARTY' ? 'TWO_PARTY' : 'MULTI_PARTY';

    n.pop = Math.max(0, toFiniteNumber(n.pop, 1000));
    n.gdp = Math.max(0, toFiniteNumber(n.gdp, 100));
    n.industry = Math.max(0, toFiniteNumber(n.industry, 10));
    n.tech = Math.min(TECH_LEVELS.length - 1, Math.max(0, Math.floor(toFiniteNumber(n.tech, 0))));
    n.stability = clamp(toFiniteNumber(n.stability, 100), 0, 100);
    n.governance = toFiniteNumber(n.governance, 50);
    n.unrest = Math.max(0, toFiniteNumber(n.unrest, 0));
    n.soldiers = Math.max(0, toFiniteNumber(n.soldiers, 0));
    n.soldierQuality = toFiniteNumber(n.soldierQuality, 1);
    n.equipQuality = toFiniteNumber(n.equipQuality, 1);
    n.tanks = Math.max(0, toFiniteNumber(n.tanks, 0));
    n.ships = Math.max(0, toFiniteNumber(n.ships, 0));
    n.regimeNumber = Math.max(1, Math.floor(toFiniteNumber(n.regimeNumber, 1)));
    n.masterId = Number.isInteger(n.masterId) ? n.masterId : -1;
    n.allianceId = Number.isInteger(n.allianceId) ? n.allianceId : -1;
    n.puppetSince = toFiniteNumber(n.puppetSince, 0);
    n.rebellionCooldown = toFiniteNumber(n.rebellionCooldown, 0);
    n.aiLastActionYear = toFiniteNumber(n.aiLastActionYear, 0);
    n.aiWarWeariness = toFiniteNumber(n.aiWarWeariness, 0);
    n.megaCoreTiles = Math.max(0, toFiniteNumber(n.megaCoreTiles, 0));
    n.lastEnclaveSaleYear = toFiniteNumber(n.lastEnclaveSaleYear, -1);
    n.lastGdp = toFiniteNumber(n.lastGdp, n.gdp);
    n.lastHistoryYear = toFiniteNumber(n.lastHistoryYear, 0);
    n.parliamentSize = Math.max(1, Math.floor(toFiniteNumber(n.parliamentSize, 100)));
    n.electionYear = toFiniteNumber(n.electionYear, 0);
    n.midtermYear = toFiniteNumber(n.midtermYear, 0);
    n.visualAngle = toFiniteNumber(n.visualAngle, 0);
    n.largestComponentSize = Math.max(0, toFiniteNumber(n.largestComponentSize, 0));

    n.isDead = n.isDead === true;
    n.isRebel = n.isRebel === true;
    n.isPuppet = n.isPuppet === true;
    n.isGrandEmpire = n.isGrandEmpire === true;
    n.isIsolationist = n.isIsolationist === true;
    n.isolationismManual = n.isolationismManual === true;
    n.isDividedGovernment = n.isDividedGovernment === true;

    n.tiles = Array.isArray(n.tiles)
        ? [...new Set(n.tiles.filter(t => Number.isInteger(t) && t >= 0 && t < mapLength))]
        : [];
    n.megaHomelandTiles = Array.isArray(n.megaHomelandTiles)
        ? n.megaHomelandTiles.filter(t => Number.isInteger(t) && t >= 0 && t < mapLength)
        : [];
    n.cities = (Array.isArray(n.cities) ? n.cities : [])
        .filter(c => c && typeof c === 'object'
            && Number.isInteger(c.tileIdx) && c.tileIdx >= 0 && c.tileIdx < mapLength)
        .map(c => {
            c.name = toSafeString(c.name, '都市');
            c.nationId = Number.isInteger(c.nationId) ? c.nationId : n.id;
            c.unrest = toFiniteNumber(c.unrest, 0);
            c.partySupport = normalizeNumberRecord(c.partySupport);
            return c;
        });
    // 系譜を含まない新形式のセーブとの互換性を保つ。
    n.history = normalizeHistoryEntries(n.history);
    n.supportHistory = (Array.isArray(n.supportHistory) ? n.supportHistory : [])
        .filter(h => h && typeof h === 'object')
        .slice(-SUPPORT_HISTORY_LIMIT)
        .map(h => ({
            year: toFiniteNumber(h.year, 0),
            parties: (Array.isArray(h.parties) ? h.parties : [])
                .filter(pd => pd && typeof pd === 'object')
                .slice(0, 20)
                .map(pd => ({
                    name: toSafeString(pd.name, ''),
                    color: safeColor(pd.color),
                    support: toFiniteNumber(pd.support, 0)
                }))
        }));
    n.relations = normalizeNumberRecord(n.relations);
    n.warStartedAt = normalizeNumberRecord(n.warStartedAt);
    n.defensiveWins = normalizeNumberRecord(n.defensiveWins);
    n.warContribution = normalizeNumberRecord(n.warContribution);
    n.isolationWarTargets = normalizeNumberRecord(n.isolationWarTargets);
    n.truces = normalizeNumberRecord(n.truces);
    n.puppetDemandAt = normalizeNumberRecord(n.puppetDemandAt);
    n.warGoalPuppet = normalizeNumberRecord(n.warGoalPuppet);
    n.warStartTiles = normalizeNumberRecord(n.warStartTiles);
    n.atWarWith = normalizeIdArray(n.atWarWith);
    n.allies = normalizeIdArray(n.allies);
    n.organizationIds = normalizeIdArray(n.organizationIds);
    n.centroid = normalizeCentroid(n.centroid);
    n.visualCentroid = normalizeCentroid(n.visualCentroid);

    n.parties = (Array.isArray(n.parties) ? n.parties : [])
        .filter(pd => pd && typeof pd === 'object')
        .slice(0, 20)
        .map(pd => ({
            name: toSafeString(pd.name, '政党'),
            color: safeColor(pd.color),
            support: toFiniteNumber(pd.support, 0),
            seats: Math.max(0, Math.floor(toFiniteNumber(pd.seats, 0))),
            ideology: toSafeString(pd.ideology, '', 100)
        }));
    n.president = (n.president && typeof n.president === 'object')
        ? {
            name: toSafeString(n.president.name, n.leader),
            party: toSafeString(n.president.party, ''),
            ideology: toSafeString(n.president.ideology, '', 100),
            approval: clamp(toFiniteNumber(n.president.approval, 50), 0, 100),
            term: Math.max(1, Math.floor(toFiniteNumber(n.president.term, 1)))
        }
        : null;
}

function sanitizeLoadedAlliance(a) {
    a.id = Number.isInteger(a.id) ? a.id : -1;
    a.name = toSafeString(a.name, '同盟');
    a.leaderId = Number.isInteger(a.leaderId) ? a.leaderId : -1;
    a.color = safeColor(a.color);
    a.members = normalizeIdArray(a.members);
    a.history = normalizeHistoryEntries(a.history);
    a.visualCentroid = normalizeCentroid(a.visualCentroid);
    a.visualAngle = toFiniteNumber(a.visualAngle, 0);
    a.largestComponentSize = Math.max(0, toFiniteNumber(a.largestComponentSize, 0));
    a.visualLabelSpan = Math.max(0, toFiniteNumber(a.visualLabelSpan, 0));
    a.labelUseFormal = typeof a.labelUseFormal === 'boolean' ? a.labelUseFormal : null;
    a.customName = a.customName === true;
}

function sanitizeLoadedOrganization(o) {
    o.id = Number.isInteger(o.id) ? o.id : -1;
    o.name = toSafeString(o.name, '国際機関');
    o.members = normalizeIdArray(o.members);
}

function sanitizeLoadedPact(p) {
    p.id = Number.isInteger(p.id) ? p.id : -1;
    p.name = toSafeString(p.name, '秘密分割協定');
    p.invader1Id = Number.isInteger(p.invader1Id) ? p.invader1Id : -1;
    p.invader2Id = Number.isInteger(p.invader2Id) ? p.invader2Id : -1;
    p.targetId = Number.isInteger(p.targetId) ? p.targetId : -1;
    p.signedYear = toFiniteNumber(p.signedYear, 0);
    p.status = toSafeString(p.status, '', 50);
}

function loadGame(file) {
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            // UTF-8 BOM付きのファイルや、拡張子を変更したセーブも読めるようにする。
            const text = typeof e.target.result === 'string' ? e.target.result.replace(/^\uFEFF/, '') : '';
            const data = JSON.parse(text);

            // 破損ファイルや別形式の JSON を、途中まで反映してから失敗させない。
            // グローバル変数へ代入する前に、必須フィールドの存在・型をすべて確認する。
            const isArrayOfLength = (value, length) => Array.isArray(value) && value.length === length;
            const mapLength = Number.isInteger(data && data.width) && Number.isInteger(data && data.height)
                ? data.width * data.height : -1;
            if (!data || typeof data !== 'object' || Array.isArray(data)
                || !Number.isInteger(data.width) || !Number.isInteger(data.height)
                || data.width <= 0 || data.height <= 0
                || mapLength > 4_000_000
                || !isArrayOfLength(data.grid, mapLength)
                || !isArrayOfLength(data.ownerGrid, mapLength)
                || !Array.isArray(data.nations)
                || data.nations.length > 10000
                || (data.alliances !== undefined && !Array.isArray(data.alliances))
                || (data.organizations !== undefined && !Array.isArray(data.organizations))
                || (data.partitionPacts !== undefined && !Array.isArray(data.partitionPacts))) {
                throw new Error('セーブデータの形式が正しくありません');
            }

            // マップ配列は数値以外を受け付けない。JSONのnull等が混じったファイルを
            // 読み込むと、後段の描画・シミュレーションで別の例外になるためここで止める。
            const isNumberArray = value => Array.isArray(value) && value.every(Number.isFinite);
            if (!isNumberArray(data.grid) || !isNumberArray(data.ownerGrid)
                || (data.elevationGrid !== undefined && !isNumberArray(data.elevationGrid))
                || (data.climateGrid !== undefined && !isNumberArray(data.climateGrid))
                || (data.militaryGrid !== undefined && !isNumberArray(data.militaryGrid))) {
                throw new Error('マップデータが壊れています');
            }

            // 旧セーブには追加前の配列が存在しないことがある。
            const loadedNations = data.nations;
            if (loadedNations.some(n => !n || typeof n !== 'object' || !Number.isInteger(n.id))
                || new Set(loadedNations.map(n => n.id)).size !== loadedNations.length) {
                throw new Error('国家データが壊れています');
            }
            const loadedAlliances = Array.isArray(data.alliances) ? data.alliances : [];
            const loadedOrganizations = Array.isArray(data.organizations) ? data.organizations : [];
            const loadedPacts = Array.isArray(data.partitionPacts) ? data.partitionPacts : [];
            if (loadedAlliances.length > 10000 || loadedOrganizations.length > 10000
                || loadedPacts.length > 10000
                || loadedAlliances.some(a => !a || typeof a !== 'object')
                || loadedOrganizations.some(o => !o || typeof o !== 'object')
                || loadedPacts.some(p => !p || typeof p !== 'object')) {
                throw new Error('同盟・国際機関データが壊れています');
            }

            // 文字列・色・数値・配列の型をここで揃える (XSS対策と例外防止)。
            loadedNations.forEach(n => sanitizeLoadedNation(n, mapLength));
            loadedAlliances.forEach(sanitizeLoadedAlliance);
            loadedOrganizations.forEach(sanitizeLoadedOrganization);
            loadedPacts.forEach(sanitizeLoadedPact);
            const loadedGrid = data.grid.map(v => {
                const t = Math.floor(v);
                return t >= 0 && t <= 4 ? t : 0;
            });
            const loadedOwnerGrid = data.ownerGrid.map(v => Number.isInteger(v) ? v : -1);
            const hasClimateGrid = isArrayOfLength(data.climateGrid, mapLength);
            const loadedClimateGrid = hasClimateGrid
                ? data.climateGrid.map(v => Math.min(6, Math.max(0, Math.floor(v))))
                : new Array(mapLength).fill(0);

            width = data.width;
            height = data.height;
            currentScenario = toSafeString(data.currentScenario, 'BLITZKRIEG', 50);
            activeScenario = toSafeString(data.activeScenario, currentScenario, 50);
            grid = loadedGrid;
            elevationGrid = isArrayOfLength(data.elevationGrid, mapLength)
                ? data.elevationGrid : new Array(mapLength).fill(0);
            climateGrid = loadedClimateGrid;
            militaryGrid = isArrayOfLength(data.militaryGrid, mapLength)
                ? data.militaryGrid : new Array(mapLength).fill(0);
            ownerGrid = loadedOwnerGrid;
            if (!hasClimateGrid) generateClimateMap();
            nations = loadedNations;
            const nextIdAfter = (items, counter) => Math.max(
                Number.isInteger(counter) ? counter : 0,
                items.reduce((max, item) => Math.max(max, item.id + 1), 0));
            nationIdCounter = nextIdAfter(nations, data.nationIdCounter);
            alliances = loadedAlliances;
            allianceIdCounter = nextIdAfter(alliances, data.allianceIdCounter);
            organizations = loadedOrganizations;
            orgIdCounter = nextIdAfter(organizations, data.orgIdCounter);
            year = toFiniteNumber(data.year, 1);
            // 世界統計・シード。旧セーブには無いので空・不明で補う。
            worldStats = normalizeWorldStats(data.worldStats, data.worldSeed);
            worldSeed = worldStats.seed;
            worldTension = clamp(toFiniteNumber(data.worldTension, 0), 0, 100);
            hasExperiencedHighWorldTension = data.hasExperiencedHighWorldTension !== undefined
                ? data.hasExperiencedHighWorldTension === true
                : worldTension >= 70;
            isUnitedNationsEstablished = data.isUnitedNationsEstablished !== undefined
                ? data.isUnitedNationsEstablished === true
                : organizations.some(org => org.name === UNITED_NATIONS_NAME);
            hegemonId = Number.isInteger(data.hegemonId) ? data.hegemonId : -1;
            hegemonStatus = typeof data.hegemonStatus === 'string'
                ? data.hegemonStatus.slice(0, 100) : '';
            highTensionDuration = toFiniteNumber(data.highTensionDuration, 0);
            isDemocracyAwakened = data.isDemocracyAwakened === true;
            isSocialismSprouted = data.isSocialismSprouted === true;
            isDemocracyDefeated = data.isDemocracyDefeated === true;
            isSocialismDefeated = data.isSocialismDefeated === true;
            hasHadDemocracy = data.hasHadDemocracy === true;
            hasHadSocialism = data.hasHadSocialism === true;
            isWorldUnified = data.isWorldUnified === true;
            internationalAllianceId = Number.isInteger(data.internationalAllianceId)
                ? data.internationalAllianceId : -1;
            internationalVersion = Math.max(1, Math.floor(toFiniteNumber(data.internationalVersion, 1)));
            hasShownInternationalModal = data.hasShownInternationalModal === true;
            alliedNationsId = Number.isInteger(data.alliedNationsId) ? data.alliedNationsId : -1;
            hasShownAlliedNationsModal = data.hasShownAlliedNationsModal === true;
            isSpecialAlliancesEnabled = data.isSpecialAlliancesEnabled === true;
            isEventModalEnabled = data.isEventModalEnabled === true;
            isIslandDefenseEnabled = data.isIslandDefenseEnabled !== undefined
                ? data.isIslandDefenseEnabled === true : true;
            isIsolationismEnabled = data.isIsolationismEnabled !== undefined
                ? data.isIsolationismEnabled === true : true;
            isFixedProperNamesEnabled = data.isFixedProperNamesEnabled === true;
            // 文字のカメラ追従（角度）。旧セーブには無いのでオフで補う。
            isLabelCameraFollowEnabled = data.isLabelCameraFollowEnabled === true;
            fixedProperNamePool = Array.isArray(data.fixedProperNamePool)
                ? [...new Set(data.fixedProperNamePool
                    .filter(name => typeof name === 'string' && name.length > 0)
                    .map(name => name.slice(0, 200)))].slice(0, 10000)
                : [];
            // 固定名の土地。旧セーブには無いので空で補い、後で
            // 国家・地域メモリ・都市メモリから復元する。
            fixedProperNamePlaces = Array.isArray(data.fixedProperNamePlaces)
                ? data.fixedProperNamePlaces
                    .filter(place => place && typeof place === 'object'
                        && typeof place.baseName === 'string' && place.baseName.length > 0
                        && Number.isFinite(place.x) && Number.isFinite(place.y))
                    .map(place => ({
                        baseName: place.baseName.slice(0, 200),
                        cultureType: place.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                        x: place.x, y: place.y,
                        nationId: Number.isInteger(place.nationId) ? place.nationId : -1,
                        isCapital: place.isCapital === true
                    })).slice(0, 10000)
                : [];
            // 地域ごとの国名メモリ。旧セーブには無いので空で補う。
            // 旧形式（8×8セル・単一オブジェクト）は、記録座標から細セルへ移して読む。
            // 新形式（32×32相当の細セル・前身国の配列）はそのまま読む。
            regionNameMemory = {};
            if (data.regionNameMemory && typeof data.regionNameMemory === 'object'
                && !Array.isArray(data.regionNameMemory)) {
                const normalizeRegionEntry = (entry, fallbackX, fallbackY) => {
                    if (!entry || typeof entry !== 'object') return null;
                    if (typeof entry.baseName !== 'string' || entry.baseName.length === 0) return null;
                    return {
                        baseName: entry.baseName.slice(0, 200),
                        cultureType: entry.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                        year: toFiniteNumber(entry.year, 0),
                        x: toFiniteNumber(entry.x, fallbackX),
                        y: toFiniteNumber(entry.y, fallbackY),
                        nationId: Number.isInteger(entry.nationId) ? entry.nationId : -1,
                        continent: Number.isInteger(entry.continent) ? entry.continent : -1,
                        climate: Number.isInteger(entry.climate) ? entry.climate : 3
                    };
                };
                Object.entries(data.regionNameMemory).slice(0, 2048).forEach(([key, stored]) => {
                    if (!/^-?\d+,-?\d+$/.test(key)) return;
                    const [kx, ky] = key.split(',').map(v => parseInt(v, 10));
                    const entries = Array.isArray(stored) ? stored.slice(0, 4) : [stored];
                    entries.forEach(entry => {
                        // 座標が無い旧データは、旧セル（幅/8）の中心を位置として使う。
                        const legacyCell = Math.max(8, Math.round((width || 128) / 8));
                        const normalized = normalizeRegionEntry(entry,
                            kx * legacyCell + legacyCell / 2, ky * legacyCell + legacyCell / 2);
                        if (!normalized) return;
                        const fineKey = regionKeyForXY(
                            Math.min(Math.max(0, Math.floor(normalized.x)), (width || 128) - 1),
                            Math.min(Math.max(0, Math.floor(normalized.y)), (height || width || 128) - 1));
                        const existing = Array.isArray(regionNameMemory[fineKey])
                            ? regionNameMemory[fineKey] : [];
                        if (existing.some(e => e.nationId === normalized.nationId
                            && e.baseName === normalized.baseName)) return;
                        regionNameMemory[fineKey] = [...existing, normalized].slice(0, 4);
                    });
                });
            }
            // 都市ごとの国名メモリ。旧セーブには無いので空で補う。
            cityNameMemory = {};
            if (data.cityNameMemory && typeof data.cityNameMemory === 'object'
                && !Array.isArray(data.cityNameMemory)) {
                Object.entries(data.cityNameMemory).slice(0, 4096).forEach(([key, entry]) => {
                    if (!/^\d+$/.test(key) || !entry || typeof entry !== 'object') return;
                    if (typeof entry.baseName !== 'string' || entry.baseName.length === 0) return;
                    cityNameMemory[key] = {
                        baseName: entry.baseName.slice(0, 200),
                        cultureType: entry.cultureType === 'KANJI' ? 'KANJI' : 'ALPHABET',
                        year: toFiniteNumber(entry.year, 0),
                        x: toFiniteNumber(entry.x, 0),
                        y: toFiniteNumber(entry.y, 0),
                        nationId: Number.isInteger(entry.nationId) ? entry.nationId : -1,
                        cityName: typeof entry.cityName === 'string' ? entry.cityName.slice(0, 200) : '',
                        isCapital: entry.isCapital === true
                    };
                });
            }
            // 国名の継承度合い。旧セーブには無いので既定値で補う。
            nameInheritanceLevel = clampNameInheritanceLevel(data.nameInheritanceLevel);
            // 地図の回転（表示設定）。旧セーブの傾き（mapTiltDeg）は
            // 意味が違うので引き継がず、回転が無ければ0度で補う。
            mapRotationDeg = normalizeMapRotationDeg(data.mapRotationDeg);
            frameCounter = toFiniteNumber(data.frameCounter, 0);
            simSpeed = Number.isFinite(data.simSpeed) ? Math.min(20, Math.max(1, data.simSpeed)) : 10;

            concertDuration = Math.max(0, toFiniteNumber(data.concertDuration, 0));
            concertMembers = normalizeIdArray(data.concertMembers);
            partitionPacts = loadedPacts;
            pactIdCounter = nextIdAfter(partitionPacts, data.pactIdCounter);
            selectedNationId = -1;

            if (isFixedProperNamesEnabled && fixedProperNamePool.length === 0) {
                captureFixedProperNamePool();
            }
            if (isFixedProperNamesEnabled) ensureFixedProperNamePlaces();

            // Rehydrate
            nations.forEach(n => {
                Object.setPrototypeOf(n, Nation.prototype);
                n.cities.forEach(c => Object.setPrototypeOf(c, City.prototype));
                sanitizePolicyTree(n);
            });
            // GRACEFUL_US の国内政治処理は政党と大統領の存在を前提にするため、
            // 欠けたセーブでは最低限の初期値を補う。
            if (activeScenario === 'GRACEFUL_US' && nations[0] && !nations[0].isDead) {
                if (!nations[0].parties || nations[0].parties.length === 0) {
                    nations[0].generateParties();
                }
                if (!nations[0].president) {
                    nations[0].president = {
                        name: nations[0].leader,
                        party: nations[0].parties[0] ? nations[0].parties[0].name : '',
                        ideology: '',
                        approval: 50,
                        term: 1
                    };
                }
            }
            alliances.forEach(a => {
                Object.setPrototypeOf(a, Alliance.prototype);
                a.updateCentroid();
            });
            organizations.forEach(o => {
                Object.setPrototypeOf(o, InternationalOrganization.prototype);
            });
            nations.forEach(n => n.updateCentroid());

            invalidateTerrainCaches();
            allianceSnapshot = null;
            updateContinents();

            // Update UI
            document.getElementById('info-year').innerText = year;
            document.getElementById('top-ui-year').innerText = year;
            document.getElementById('info-tension').innerText = worldTension.toFixed(1) + "%";
            document.getElementById('top-ui-tension').innerText = worldTension.toFixed(1) + "%";
            document.getElementById('simSpeed').value = simSpeed;
            // 旧実装に残っていた未定義関数を呼ばない。設定UIは下でまとめて更新する。
            updateGameRulesUI();

            const cEl = document.getElementById('info-concert');
            if (cEl) {
                if (concertDuration > 0) {
                    cEl.innerText = `発足中 (残り ${concertDuration}年)`;
                    cEl.style.color = "#00ffff";
                } else {
                    cEl.innerText = "非発足";
                    cEl.style.color = "#ccc";
                }
            }
            
            // Switch to sim mode
            document.getElementById('menu-panel').style.display = 'none';
            document.getElementById('sim-panel').style.display = 'block';
            document.getElementById('nation-panel').style.display = 'none';
            isDrawing = false;
            isTerrainEditMode = false;
            document.getElementById('btn-terrain-edit').innerText = '🛠 地形編集: オフ';
            document.getElementById('btn-terrain-edit').style.background = '#d35400';
            document.getElementById('sim-edit-tools').style.display = 'none';
            
            isPaused = true;
            mapDirty = true;
            renderRevision++;
            
            log("ゲームをロードしました。", "log-info");
        } catch(err) {
            console.error(err);
            alert(`ロードに失敗しました。\n${err && err.message ? err.message : 'ファイルを確認してください。'}`);
        }
    };
    reader.onerror = () => {
        alert("ファイルの読み込みに失敗しました。");
    };
    reader.readAsText(file);
}

function populateSelect(id, options) {
    const el = document.getElementById(id);
    el.innerHTML = '';
    options.forEach(opt => {
        const o = document.createElement('option');
        o.value = opt;
        o.innerText = opt;
        el.appendChild(o);
    });
}

function showEventModal(config) {
    if (!isEventModalEnabled) return;
    const modal = document.getElementById('event-modal');
    if (!modal) return;

    // Set badge / icon / category
    const iconEl = document.getElementById('event-modal-icon');
    const catEl = document.getElementById('event-modal-category');
    const titleEl = document.getElementById('event-modal-title');
    const descEl = document.getElementById('event-modal-desc');
    const detailsEl = document.getElementById('event-modal-details');

    if (iconEl) iconEl.innerText = config.icon || '📜';
    if (catEl) catEl.innerText = config.category || '歴史的出来事';
    if (titleEl) titleEl.innerText = config.title || '歴史的転換点';
    if (descEl) descEl.innerText = config.description || '';

    if (detailsEl) {
        if (config.details) {
            detailsEl.innerText = config.details;
            detailsEl.style.display = 'block';
        } else {
            detailsEl.style.display = 'none';
        }
    }

    // Set theme custom properties
    modal.style.setProperty('--event-theme-color', config.themeColor || 'var(--color-primary)');
    modal.style.setProperty('--event-theme-glow', config.themeGlow || 'rgba(0, 240, 255, 0.4)');
    modal.style.setProperty('--event-theme-bg', config.themeBg || 'rgba(0, 240, 255, 0.12)');

    // Auto-pause simulation so the user can read the event modal
    isPaused = true;

    modal.style.display = 'block';
}

function closeEventModal() {
    const modal = document.getElementById('event-modal');
    if (modal) {
        modal.style.display = 'none';
    }
}

function openEditNationModal() {
    if (selectedNationId === -1) return;
    const n = nations.find(nat => nat.id === selectedNationId);
    if (!n) return;

    const modal = document.getElementById('edit-nation-modal');
    document.getElementById('edit-n-basename').value = n.baseName;
    
    populateSelect('edit-n-sys-broad', POLITICAL_SYSTEMS.BROAD);
    document.getElementById('edit-n-sys-broad').value = n.sysBroad;
    
    updateDetailedAndSovereignOptions(n.sysBroad);
    document.getElementById('edit-n-sys-detailed').value = n.sysDetailed || n.govType;
    document.getElementById('edit-n-sov').value = n.sovereign;
    
    populateSelect('edit-n-struct', POLITICAL_SYSTEMS.STRUCTURE);
    document.getElementById('edit-n-struct').value = n.stateStruct;
    
    populateSelect('edit-n-eco', POLITICAL_SYSTEMS.ECONOMIC);
    document.getElementById('edit-n-eco').value = n.ecoIdeology;
    document.getElementById('edit-n-isolationism').value = n.isIsolationist ? 'true' : 'false';
    
    updateEditPreview();
    modal.style.display = 'block';
}

function updateDetailedAndSovereignOptions(broad) {
    populateSelect('edit-n-sys-detailed', POLITICAL_SYSTEMS.DETAILED[broad]);
    populateSelect('edit-n-sov', POLITICAL_SYSTEMS.SOVEREIGN[broad]);
}

function updateEditPreview() {
    const baseName = document.getElementById('edit-n-basename').value;
    const sysBroad = document.getElementById('edit-n-sys-broad').value;
    const sysDetailed = document.getElementById('edit-n-sys-detailed').value;
    const stateStruct = document.getElementById('edit-n-struct').value;
    const sovereign = document.getElementById('edit-n-sov').value;
    const ecoIdeology = document.getElementById('edit-n-eco').value;
    
    if (selectedNationId === -1) return;
    const n = nations.find(nat => nat.id === selectedNationId);
    if (!n) return;

    // Create a dummy object to use getNationSuffix
    const dummy = {
        id: n.id,
        isPuppet: n.isPuppet,
        masterId: n.masterId,
        isGrandEmpire: n.isGrandEmpire,
        sysBroad: sysBroad,
        sysDetailed: sysDetailed,
        stateStruct: stateStruct,
        sovereign: sovereign,
        ecoIdeology: ecoIdeology,
        regimeNumber: n.regimeNumber
    };
    
    const nameInfo = getNationSuffix(dummy);
    document.getElementById('edit-n-preview').innerText = nameInfo.prefix + baseName + nameInfo.suffix;
}
