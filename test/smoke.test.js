// 依存ゼロのスモークテスト。
// 本体 (src/script.js) はブラウザ前提なので、最小限のDOMスタブを用意して
// Nodeのvmで読み込み、世界生成と数年のシミュレーションが例外なく進むこと、
// WW1プリセット (.terl) 3ファイルが整合していて読み込めることを確認する。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function makeElement() {
    const el = {
        style: { setProperty() {} },
        children: [],
        innerText: '',
        innerHTML: '',
        value: '',
        className: '',
        dataset: {},
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        addEventListener() {},
        appendChild(child) { el.children.push(child); return child; },
        prepend(child) { el.children.unshift(child); },
        remove() {},
        click() {},
        setAttribute() {},
        querySelectorAll: () => [],
        getBoundingClientRect: () => ({ width: 800, height: 600 }),
        getContext: () => new Proxy({}, {
            get: (target, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => {}),
            set: () => true,
        }),
    };
    Object.defineProperty(el, 'lastChild', {
        get: () => el.children[el.children.length - 1],
    });
    return el;
}

function loadGame() {
    const elements = new Map();
    const sandbox = {
        console,
        navigator: {},
        performance: { now: () => Date.now() },
        alert(message) { throw new Error('alert: ' + message); },
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        Worker: class { postMessage() {} terminate() {} },
        FileReader: class {
            readAsText(file) { this.onload({ target: { result: file } }); }
        },
        Blob: class {},
        URL: { createObjectURL: () => '', revokeObjectURL() {} },
        requestAnimationFrame: () => 0,
        cancelAnimationFrame() {},
        innerWidth: 1280,
        innerHeight: 800,
        devicePixelRatio: 1,
        addEventListener() {},
        document: {
            getElementById(id) {
                if (!elements.has(id)) elements.set(id, makeElement());
                return elements.get(id);
            },
            createElement: () => makeElement(),
            querySelectorAll: () => [],
            addEventListener() {},
            body: makeElement(),
            activeElement: { tagName: 'BODY' },
        },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    const code = fs.readFileSync(path.join(ROOT, 'src', 'script.js'), 'utf8');
    vm.runInContext(code, sandbox, { filename: 'src/script.js' });
    return sandbox;
}

function run(sandbox, code) {
    return vm.runInContext(code, sandbox);
}

function advanceYears(sandbox, years) {
    for (let i = 0; i < years; i++) {
        run(sandbox, 'simulateTick(); year++;');
    }
}

test('本体が読み込めて、描いた陸地から世界を生成して数年進められる', () => {
    const game = loadGame();
    assert.equal(typeof game.generateWorld, 'function');
    assert.equal(typeof game.simulateTick, 'function');
    assert.equal(typeof game.loadGame, 'function');

    // 中央に丸い大陸を描いてから生成する（通常はブラシで描く部分）。
    run(game, `
        initGrid(64);
        year = 1;
        for (let y = 8; y < 56; y++) {
            for (let x = 8; x < 56; x++) {
                if ((x - 32) ** 2 + (y - 32) ** 2 < 24 ** 2) grid[y * width + x] = 1;
            }
        }
        generateWorld();
    `);
    assert.ok(run(game, 'nations.length') > 0, '国が生成される');

    advanceYears(game, 5);
    assert.equal(run(game, 'year'), 6);
    assert.ok(run(game, 'nations.filter(n => !n.isDead).length') > 0, '生き残る国がいる');
});

const WW1_PRESETS = [
    { file: 'create/ww1-1914-europe-64.terl', size: 64 },
    { file: 'create/ww1-1914-europe-128.terl', size: 128 },
    { file: 'create/ww1-1914.terl', size: 256 },
];

for (const preset of WW1_PRESETS) {
    test(`WW1プリセット ${preset.file} が整合していて読み込める`, () => {
        const text = fs.readFileSync(path.join(ROOT, preset.file), 'utf8');
        const data = JSON.parse(text);

        assert.equal(data.version, 2);
        assert.equal(data.width, preset.size);
        assert.equal(data.height, preset.size);
        assert.equal(data.year, 1914);
        assert.equal(data.nations.length, 23);

        const mapLength = preset.size * preset.size;
        for (const key of ['grid', 'ownerGrid']) {
            assert.equal(data[key].length, mapLength, key + ' の長さ');
            assert.ok(data[key].every(Number.isFinite), key + ' は数値のみ');
        }
        assert.ok(data.grid.every(v => v >= 0 && v <= 4), '地形値の範囲');

        const nationIds = new Set(data.nations.map(n => n.id));
        assert.equal(nationIds.size, data.nations.length, '国家IDが重複しない');
        assert.ok(
            data.ownerGrid.every(id => id === -1 || nationIds.has(id)),
            '領土の所有者は実在する国か無主地',
        );
        for (const nation of data.nations) {
            assert.ok(data.ownerGrid.includes(nation.id), nation.name + ' に領土がある');
        }

        const game = loadGame();
        game.__presetText = text;
        run(game, 'loadGame(__presetText);');
        assert.equal(run(game, 'width'), preset.size);
        assert.equal(run(game, 'nations.length'), 23);
        assert.equal(run(game, 'year'), 1914);

        advanceYears(game, 3);
        assert.equal(run(game, 'year'), 1917);
        assert.ok(run(game, 'nations.filter(n => !n.isDead).length') > 0);
    });
}
