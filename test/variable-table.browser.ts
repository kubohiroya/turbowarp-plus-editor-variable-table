// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {build} from 'esbuild';
import {chromium, type Browser, type Page} from '@playwright/test';

const host = `
import {mountVariableTable} from './dist/index.js';
const j = JSON.stringify;
const list = (name, value) => ({id: name, name, type: 'list', value});
const variables = Object.fromEntries([
    list('scores', [j({name: 'A', score: 82, tags: ['x', 'y']}), j({name: 'B', score: 47}), j({name: 'C', score: null, memo: ''})]),
    list('maze', ['[1,1,1]', '[1,0,1]']), list('floors', ['[[1,2],[3,4]]']),
    list('mixed', [j({a: 1}), '{"a":', 'memo', '{"id":12345678901234567890}']),
    list('held', [{name: 'A', score: 82}, {name: 'B', score: 47}]), list('both', [{a: 1}, j({a: 2})]),
    list('roster', []), list('full', Array(200000).fill('x')),
    list('log', Array.from({length: 10000}, (_, i) => j({t: i, x: i % 7})))].map(item => [item.id, item]));
const targets = {cat: {variables}};
window.changes = 0; window.gone = 0; window.locale = 'ja';
window.vm = {runtime: {getTargetById: id => targets[id], emitProjectChanged: () => window.changes++},
    setVariableValue(target, id, value) { targets[target].variables[id].value = value; return true; }};
window.declare = (id, declaration) => { vm.runtime.ext_values = {getListDeclaration: (target, list) => target === 'cat' && list === id ? declaration : undefined}; };
window.value = id => variables[id].value;
window.hold = (id, storage) => { vm.runtime.ext_holding = {getListStorage: (target, list) => target === 'cat' && list === id ? storage : undefined}; };
window.show = id => { window.mounted?.dispose(); document.querySelector('#host').replaceChildren();
    window.mounted = mountVariableTable(document.querySelector('#host'), {vm, targetId: 'cat', variableId: id, getLocale: () => window.locale, catalog: {read: async () => ({catalog: {extensions: [{id: 'kubohiroyanamedvalues', url: 'https://example.com/kubohiroyanamedvalues.js'}]}})}, onGone: () => window.gone++}); };
// A sprite with code, and an extension that reads the declaring block once it is loaded.
window.code = ({loaded = true, fail, old} = {}) => {
    const blocks = {};
    Object.assign(targets.cat, {id: 'cat', sprite: {name: 'ネコ'}, blocks: {_blocks: blocks, deleteBlock(id) { delete blocks[id]; },
        blocklyListen(event) { if (event.type === 'delete') for (const id of event.ids) delete blocks[id]; else blocks[event.blockId].fields[event.name].value = event.newValue; }}});
    const id = 'kubohiroyanamedvalues';
    vm.extensionManager = {isExtensionLoaded: () => loaded};
    vm.shareBlocksToTarget = async (given) => {
        await new Promise(done => setTimeout(done, 50));
        if (fail) throw new Error(fail);
        window.urls = given.extensionURLs;
        loaded = true;
        vm.runtime.ext_values = {getListDeclaration: (target, list) => {
            const made = Object.values(blocks).find(item => item.opcode === id + '_declareList' && blocks[item.inputs.LIST.block]?.fields.LIST.id === list);
            return made && {text: blocks[made.inputs.SCHEMA.block].fields.TEXT.value};
        }, getListStorage: old ? undefined : (target, list) => Object.values(blocks)
            .find(item => item.opcode === id + '_holdList' && blocks[item.inputs.LIST.block]?.fields.LIST.id === list)?.fields.STORAGE.value};
        for (const item of given.blocks) blocks[item.id] = item;
    };
    window.blocks = blocks;
};
window.remove = id => { delete variables[id]; };
`;
let browser: Browser;
before(async () => { browser = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {}); });
after(() => browser.close());

for (const react of ['react', 'react-16'] as const) {
    const run = (name: string, body: (page: Page) => Promise<void>) => test(`${react}: ${name}`, async () => {
        const bundle = await build({stdin: {contents: host, resolveDir: new URL('..', import.meta.url).pathname}, bundle: true, write: false,
            format: 'iife', define: {'process.env.NODE_ENV': '"production"'},
            alias: react === 'react' ? {} : {react: 'react-16', 'react-dom': 'react-dom-16'}});
        const page = await browser.newPage({viewport: {width: 800, height: 640}});
        page.setDefaultTimeout(5000);
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setContent('<!DOCTYPE html><html lang="ja"><body style="margin:0"><div id="host" style="height:640px"></div></body></html>');
        await page.addScriptTag({content: bundle.outputFiles[0].text});
        try {
            await body(page);
            assert.deepEqual(errors, []);
        } finally {
            await page.close();
        }
    });
    const show = (page: Page, id: string) => page.evaluate(name => (window as any).show(name), id);
    const value = (page: Page, id: string) => page.evaluate(name => (window as any).value(name), id) as Promise<unknown[]>;
    const cell = (page: Page, row: number, column: number) => page.locator(`[data-cell="${row}:${column}"]`);
    const type = async (page: Page, text: string) => { await page.locator('[data-value]').fill(text); await page.keyboard.press('Enter'); };

    run('a cell keeps its type, and undo puts the item back', async page => {
        await show(page, 'scores');
        await cell(page, 0, 1).click();
        await type(page, 'x');
        assert.equal(await page.locator('.error').count(), 1);
        await type(page, '90');
        assert.equal((await value(page, 'scores'))[0], '{"name":"A","score":90,"tags":["x","y"]}');
        await cell(page, 0, 0).click();
        await type(page, '7');
        assert.equal((await value(page, 'scores'))[0], '{"name":"7","score":90,"tags":["x","y"]}');
        assert.equal(await page.evaluate(() => (window as any).changes), 2);
        await page.getByRole('button', {name: '元に戻す'}).click();
        await page.getByRole('button', {name: '元に戻す'}).click();
        assert.equal((await value(page, 'scores'))[0], '{"name":"A","score":82,"tags":["x","y"]}');
    });
    run('a refused undo stays pending and only successful commits notify', async page => {
        await show(page, 'held');
        const changes = () => page.evaluate(() => (window as any).changes);
        const undo = page.getByRole('button', {name: '元に戻す'});
        const redo = page.getByRole('button', {name: 'やり直す'});
        await cell(page, 0, 1).click();
        await type(page, '90');
        assert.equal(await changes(), 1);
        await page.evaluate(() => {
            const vm = (window as any).vm;
            const original = vm.setVariableValue;
            vm.setVariableValue = () => {vm.setVariableValue = original; return false;};
        });
        await undo.click();
        assert.equal(await changes(), 1);
        assert.equal((await value(page, 'held'))[0].score, 90);
        assert.ok(await redo.isDisabled());
        await undo.click();
        assert.equal(await changes(), 2);
        assert.equal((await value(page, 'held'))[0].score, 82);
        await redo.click();
        assert.equal(await changes(), 3);
        assert.equal((await value(page, 'held'))[0].score, 90);
    });
    run('no key, null and empty text look different, and sorting leaves the list alone', async page => {
        await show(page, 'scores');
        const before = await value(page, 'scores');
        assert.deepEqual(await Promise.all([cell(page, 0, 3), cell(page, 2, 1), cell(page, 2, 3)].map(item => item.innerText())), ['—', 'null', '空の文字列']);
        await page.locator('.head button', {hasText: 'score'}).click();
        await page.locator('.head button', {hasText: 'score'}).click();
        assert.deepEqual(await value(page, 'scores'), before);
    });
    run('a nested value opens in the tree', async page => {
        await show(page, 'scores');
        await cell(page, 0, 2).click();
        await page.locator('.node', {hasText: 'x'}).locator('.leaf').last().click();
        await type(page, 'z');
        assert.match(String((await value(page, 'scores'))[0]), /"tags":\["z","y"\]/);
        await show(page, 'floors');
        assert.equal(await page.getByRole('tree').count(), 1);
    });
    run('the project changes the cell being edited', async page => {
        await show(page, 'scores');
        await cell(page, 1, 1).click();
        await page.locator('[data-value]').fill('100');
        await page.evaluate(() => { (window as any).value('scores')[1] = '{"name":"B","score":5}'; });
        await page.locator('.conflict').waitFor();
        await page.keyboard.press('Enter');
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":5}');
        await page.getByRole('button', {name: '入力した値で上書き'}).click();
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":100}');
        await page.evaluate(() => { (window as any).value('scores')[1] = 'gone'; });
        await page.getByRole('button', {name: '元に戻す'}).click();
        assert.equal((await value(page, 'scores'))[1], 'gone');
        await page.getByRole('status').waitFor();
    });
    run('rows and columns of a 2D array', async page => {
        await show(page, 'maze');
        await page.getByRole('button', {name: '列を追加'}).click();
        await page.getByRole('button', {name: '行を追加'}).click();
        assert.deepEqual(await value(page, 'maze'), ['[1,1,1,0]', '[0,0,0,0]', '[1,0,1,0]']);
    });
    run('unreadable items stay as they are', async page => {
        await show(page, 'mixed');
        assert.equal(await page.locator('em').count(), 2);
        await cell(page, 0, 0).click();
        await type(page, '2');
        assert.deepEqual(await value(page, 'mixed'), ['{"a":2}', '{"a":', 'memo', '{"id":12345678901234567890}']);
    });
    const player = {type: 'object', required: ['name', 'score'], properties: {name: {type: 'string'}, score: {type: 'integer', maximum: 80},
        tags: {type: 'array', items: {type: 'number'}}}};
    const declare = (page: Page, id: string, declaration: unknown) =>
        page.evaluate(([name, item]) => (window as any).declare(name, item), [id, declaration] as const);
    run('a declared schema marks what does not fit, in the table and the tree', async page => {
        await declare(page, 'scores', {text: 'Player', schema: player});
        await show(page, 'scores');
        assert.equal(await cell(page, 0, 1).getAttribute('title'), '宣言した範囲や許可する値に入っていません');
        assert.equal(await cell(page, 0, 2).getAttribute('title'), 'この中に、宣言と合わない値があります');
        assert.equal(await cell(page, 1, 1).getAttribute('aria-invalid'), null);
        assert.equal(await cell(page, 2, 1).getAttribute('title'), '宣言した型と合いません（null）');
        assert.match(await page.locator('.schema summary', {hasText: '型の宣言'}).innerText(), /型の宣言：Player$/);
        await cell(page, 1, 1).click();
        await type(page, '99');
        assert.equal(await cell(page, 1, 1).getAttribute('aria-invalid'), 'true');
        await cell(page, 0, 2).click();
        assert.equal(await page.locator('.node', {hasText: 'x'}).locator('.leaf.bad').last().getAttribute('title'), '宣言した型と合いません（文字列）');
        if (process.env.SCREENSHOT) {
            await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-tree.png')});
            await page.getByRole('button', {name: '表', exact: true}).click();
            await page.screenshot({path: process.env.SCREENSHOT});
        }
    });
    run('declared choices are picked from a menu, which leaves a value outside them until another is picked', async page => {
        await declare(page, 'scores', {text: 'Player', schema: {type: 'object', required: ['name'], properties: {name: {enum: ['A', 'Z']}, score: {enum: [47, 90]},
            memo: {enum: ['', 'ok']}, tags: {type: 'array', items: {enum: ['x', 'w']}}}}});
        await show(page, 'scores');
        const before = await value(page, 'scores');
        const menu = page.locator('select.choice');
        const options = () => menu.locator('option').allInnerTexts();
        await cell(page, 0, 1).click();
        assert.deepEqual(await options(), ['82（選択肢にない値）', '47', '90', 'キーなし', 'ほかの値を入力…']);
        await page.keyboard.press('Enter');
        assert.deepEqual(await value(page, 'scores'), before);
        await cell(page, 0, 1).click();
        await menu.selectOption({label: '90'});
        if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-menu.png')});
        await page.keyboard.press('Enter');
        assert.equal((await value(page, 'scores'))[0], '{"name":"A","score":90,"tags":["x","y"]}');
        await cell(page, 0, 0).click();
        assert.deepEqual(await options(), ['A', 'Z', 'ほかの値を入力…']);
        await page.keyboard.press('Escape');
        await cell(page, 1, 2).click();
        assert.equal(await menu.locator('option:checked').innerText(), 'キーなし');
        await menu.selectOption({label: '空の文字列'});
        await cell(page, 1, 0).click();
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":47,"memo":""}');
        await menu.selectOption({label: 'ほかの値を入力…'});
        await type(page, 'Bob');
        assert.equal((await value(page, 'scores'))[1], '{"name":"Bob","score":47,"memo":""}');
        await cell(page, 0, 3).click();
        await page.locator('.node', {hasText: 'y'}).locator('.leaf').last().click();
        await menu.selectOption({label: 'w'});
        await page.keyboard.press('Enter');
        assert.equal((await value(page, 'scores'))[0], '{"name":"A","score":90,"tags":["x","w"]}');
        await page.getByRole('button', {name: '元に戻す'}).click();
        assert.equal((await value(page, 'scores'))[0], '{"name":"A","score":90,"tags":["x","y"]}');
    });
    run('an opened cell takes the keys at once', async page => {
        await show(page, 'scores');
        assert.equal(await page.evaluate(() => {
            document.querySelector<HTMLElement>('[data-cell="0:1"]')!.click();
            return document.activeElement?.matches('[data-value]');
        }), true);
    });
    run('a cell opened right after another edit keeps its focus', async page => {
        await show(page, 'scores');
        // The focus returns to the cell a frame after Enter. Here that frame comes late, as on a busy machine.
        await page.evaluate(() => {
            const frame = window.requestAnimationFrame.bind(window);
            window.requestAnimationFrame = callback => window.setTimeout(() => frame(callback), 150);
        });
        await cell(page, 0, 1).click();
        await page.keyboard.press('Enter');
        await cell(page, 1, 1).click();
        await page.waitForTimeout(400);
        assert.equal(await page.locator('[data-value]').count(), 1);
        await type(page, '48');
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":48}');
    });
    run('a choice does not overwrite what the project changed meanwhile', async page => {
        await declare(page, 'scores', {text: 'Player', schema: {type: 'object', properties: {score: {enum: [47, 90]}}}});
        await show(page, 'scores');
        const column = await page.locator('.head button').allInnerTexts().then(texts => texts.indexOf('score'));
        await cell(page, 1, column).click();
        await page.locator('select.choice').selectOption({label: '90'});
        await page.evaluate(() => { (window as any).value('scores')[1] = '{"name":"B","score":5}'; });
        await page.locator('.conflict').waitFor();
        await page.keyboard.press('Enter');
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":5}');
        await page.getByRole('button', {name: '入力した値で上書き'}).click();
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":90}');
    });
    run('an empty list has the declared columns, and the declaration is followed as it changes', async page => {
        await show(page, 'roster');
        assert.equal(await page.locator('.head button').allInnerTexts().then(texts => texts.join()), '値');
        await declare(page, 'roster', {text: 'Player', schema: player});
        await page.locator('.head button', {hasText: 'score'}).waitFor();
        await page.getByRole('button', {name: '行を追加'}).click();
        assert.deepEqual(await value(page, 'roster'), ['{"name":"","score":0}']);
        await declare(page, 'roster', {text: 'Gone', error: 'unknown schema'});
        await page.locator('.schema .error', {hasText: 'unknown schema'}).waitFor();
        assert.match(await page.locator('.schema summary', {hasText: '型の宣言'}).innerText(), /型の宣言：Gone/);
        await declare(page, 'roster', {text: 'Player'});
        await page.locator('.schema .error', {hasText: 'Named Functions'}).waitFor();
        await declare(page, 'roster', undefined);
        await page.locator('.schema summary', {hasText: 'なし（中身から推定）'}).waitFor();
        assert.equal(await page.locator('.bad').count(), 0);
    });
    run('a schema written as JSON is read without Named Functions', async page => {
        await declare(page, 'scores', {text: JSON.stringify(player)});
        await show(page, 'scores');
        assert.equal(await cell(page, 0, 1).getAttribute('aria-invalid'), 'true');
        assert.equal(await page.locator('.schema .error').count(), 0);
        await declare(page, 'scores', {text: '{"type":"text"}'});
        await page.locator('.schema .error', {hasText: 'schema.type'}).waitFor();
        assert.equal(await page.locator('.bad').count(), 0);
    });
    run('values held as they are stay values when edited, and undo puts them back', async page => {
        await show(page, 'held');
        await page.locator('.raw', {hasText: '変数に入る項目（値のまま）'}).waitFor();
        await cell(page, 0, 1).click();
        await type(page, '90');
        await page.getByRole('button', {name: '行を追加'}).click();
        await page.getByRole('button', {name: '列を追加'}).click();
        await page.getByLabel('列の名前').fill('team');
        await page.keyboard.press('Enter');
        assert.deepEqual(await value(page, 'held'), [{name: 'A', score: 90, team: ''}, {name: '', score: 0, team: ''}, {name: 'B', score: 47, team: ''}]);
        assert.equal(await page.evaluate(() => String((window as any).value('held')[0])), '{"name":"A","score":90,"team":""}');
        for (let i = 0; i < 3; i++) await page.getByRole('button', {name: '元に戻す'}).click();
        assert.deepEqual(await value(page, 'held'), [{name: 'A', score: 82}, {name: 'B', score: 47}]);
    });
    run('each item keeps how it is held, until the project says how', async page => {
        await show(page, 'both');
        for (const row of [0, 1]) { await cell(page, row, 0).click(); await type(page, '5'); }
        assert.deepEqual(await value(page, 'both'), [{a: 5}, '{"a":5}']);
        await page.evaluate(() => (window as any).hold('both', 'json-text'));
        // Nothing on the screen tells when the project was looked at again.
        await page.waitForTimeout(400);
        await cell(page, 0, 0).click();
        await type(page, '6');
        assert.deepEqual(await value(page, 'both'), ['{"a":6}', '{"a":5}']);
        await page.evaluate(() => (window as any).hold('both', 'native'));
        // Text is only text now.
        await page.locator('.kind', {hasText: /^リスト · 2項目/}).waitFor();
        await page.getByRole('button', {name: '元に戻す'}).click();
        assert.deepEqual(await value(page, 'both'), [{a: 5}, '{"a":5}']);
    });
    run('a declaration is made from the guessed type after its content is shown, and undone', async page => {
        await page.evaluate(() => (window as any).code({loaded: false}));
        await show(page, 'scores');
        await page.locator('.schema summary', {hasText: '型の宣言'}).click();
        await page.getByRole('button', {name: '推定した型で宣言する…'}).click();
        const panel = page.getByRole('group', {name: '次の宣言を作ります'});
        const text = await panel.innerText();
        for (const part of ['score：数値またはnull', 'memo：文字列（なくてもよい）', 'tags：配列（中身は文字列）（なくてもよい）', 'scores の各項目は Schema {"type":"object"',
            'スプライト「ネコ」のコードの一番上', '「TurboWarp-Named-Values」も作品に加えます', 'Scratchでは開けません']) assert.ok(text.includes(part), part + ' / ' + text);
        assert.deepEqual(await page.evaluate(() => Object.keys((window as any).blocks)), []);
        if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-declare.png')});
        await page.getByRole('button', {name: 'やめる'}).click();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), '推定した型で宣言する…');
        await page.keyboard.press('Enter');
        await page.getByRole('button', {name: '宣言を作る'}).click();
        await page.locator('.schema summary', {hasText: '宣言あり'}).waitFor();
        assert.deepEqual(await page.evaluate(() => (window as any).urls), {kubohiroyanamedvalues: 'https://example.com/kubohiroyanamedvalues.js'});
        assert.equal(await page.locator('.bad').count(), 0);
        await cell(page, 1, 1).click();
        await page.getByLabel('種類').selectOption('string');
        await page.locator('[data-value]').press('Enter');
        assert.equal(await cell(page, 1, 1).getAttribute('aria-invalid'), 'true');
        await page.getByRole('button', {name: '元に戻す'}).click();
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":47}');
        await page.getByRole('button', {name: '元に戻す'}).click();
        await page.locator('.schema summary', {hasText: 'なし（中身から推定）'}).waitFor();
        await page.getByRole('button', {name: 'やり直す'}).click();
        await page.locator('.schema summary', {hasText: '宣言あり'}).waitFor();
        await page.getByRole('button', {name: 'やり直す'}).click();
        assert.equal((await value(page, 'scores'))[1], '{"name":"B","score":"47"}');
    });
    run('a declaration that cannot be made says why, and an empty list has none to offer', async page => {
        await page.evaluate(() => (window as any).code({fail: 'denied'}));
        await show(page, 'mixed');
        await page.locator('.schema summary', {hasText: '型の宣言'}).click();
        await page.getByRole('button', {name: '推定した型で宣言する…'}).click();
        await page.getByText('読めない2項目は、推定に使っていません。').waitFor();
        await page.getByRole('button', {name: '宣言を作る'}).click();
        await page.locator('.notice', {hasText: '加えられず、宣言を作れませんでした。（denied）'}).waitFor();
        assert.ok(await page.getByRole('button', {name: '宣言を作る'}).isEnabled());
        assert.ok(await page.getByRole('button', {name: '元に戻す'}).isDisabled());
        await show(page, 'roster');
        await page.locator('.schema summary', {hasText: '型の宣言'}).click();
        assert.ok(await page.getByRole('button', {name: '推定した型で宣言する…'}).isDisabled());
    });
    run('switching to values shows what changes, adds the block, and is undone in one step', async page => {
        await page.evaluate(() => (window as any).code({loaded: false}));
        await show(page, 'mixed');
        const before = await value(page, 'mixed');
        const holding = page.locator('.schema', {hasText: '項目の持ち方'});
        const says = (text: string) => holding.locator('summary', {hasText: text}).waitFor();
        await says('JSONの文字列（指定なし）');
        await holding.locator('summary').click();
        await page.getByRole('button', {name: '値のままに切り替える…'}).click();
        const text = await page.getByRole('group', {name: '値のままに切り替えます'}).innerText();
        for (const part of ['4項目のうち1項目', '1番目：文字 → 値 {"a":1}', '読めない2項目は、文字のまま残します', 'mixed の項目を 値のまま 持つ',
            'スプライト「ネコ」のコードの一番上', '「JSON [ ] の値」', 'Named-Values」も作品に加えます', 'Scratchでは開けません']) assert.ok(text.includes(part), part + ' / ' + text);
        assert.deepEqual(await value(page, 'mixed'), before);
        if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-switch.png')});
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await holding.locator('summary', {hasText: /値のまま$/}).waitFor();
        assert.deepEqual(await value(page, 'mixed'), [{a: 1}, ...before.slice(1)]);
        assert.ok(await page.getByRole('button', {name: 'JSONの文字列に切り替える…'}).isVisible());
        await page.getByRole('button', {name: '元に戻す'}).click();
        await says('指定なし');
        assert.deepEqual([await value(page, 'mixed'), await page.evaluate(() => Object.values((window as any).blocks).filter((item: any) => item.topLevel).length)], [before, 0]);
        await page.getByRole('button', {name: 'やり直す'}).click();
        await holding.locator('summary', {hasText: /値のまま$/}).waitFor();
        assert.deepEqual((await value(page, 'mixed'))[0], {a: 1});
        // The block that is there changes.
        await page.getByRole('button', {name: 'JSONの文字列に切り替える…'}).click();
        await page.getByText('今あるブロックの選択を変えます').waitFor();
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await holding.locator('summary', {hasText: /JSONの文字列$/}).waitFor();
        assert.deepEqual(await value(page, 'mixed'), before);
        await page.getByRole('button', {name: '元に戻す'}).click();
        await holding.locator('summary', {hasText: /値のまま$/}).waitFor();
        assert.deepEqual((await value(page, 'mixed'))[0], {a: 1});
    });
    for (const stale of ['closed', 'replaced']) run('a pending storage switch stops when the table is ' + stale, async page => {
        await page.evaluate(() => {
            const host = window as any;
            host.code({loaded: false});
            const share = host.vm.shareBlocksToTarget;
            host.vm.shareBlocksToTarget = async given => {
                await new Promise(resolve => { host.resume = resolve; });
                await share(given);
                host.shared = true;
            };
        });
        await show(page, 'mixed');
        const before = await value(page, 'mixed');
        await page.locator('.schema', {hasText: '項目の持ち方'}).locator('summary').click();
        await page.getByRole('button', {name: '値のままに切り替える…'}).click();
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await page.waitForFunction(() => (window as any).resume);
        await page.evaluate(reason => {
            const host = window as any;
            if (reason === 'closed') host.mounted.dispose();
            else {
                const variables = host.vm.runtime.getTargetById('cat').variables;
                variables.mixed = {...variables.mixed, value: [...variables.mixed.value]};
            }
            host.resume();
        }, stale);
        await page.waitForFunction(() => (window as any).shared);
        assert.deepEqual(await value(page, 'mixed'), before);
        assert.equal(await page.evaluate(() => (window as any).changes), 0);
        assert.equal(await page.evaluate(() => Object.keys((window as any).blocks).length), 0);
    });
    run('a list without a block becomes JSON text without one, and text that is left becomes values', async page => {
        await page.evaluate(() => (window as any).code());
        await show(page, 'both');
        const holding = page.locator('.schema', {hasText: '項目の持ち方'});
        await holding.locator('summary', {hasText: '両方が混ざっている（指定なし）'}).click();
        await page.getByRole('button', {name: 'JSONの文字列に切り替える…'}).click();
        await page.getByText('ブロックは加えません').waitFor();
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await holding.locator('summary', {hasText: 'JSONの文字列（指定なし）'}).waitFor();
        assert.deepEqual([await value(page, 'both'), await page.evaluate(() => Object.keys((window as any).blocks).length)], [['{"a":1}', '{"a":2}'], 0]);
        await page.getByRole('button', {name: '値のままに切り替える…'}).click();
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await holding.locator('summary', {hasText: /値のまま$/}).waitFor();
        await page.evaluate(() => (window as any).value('both').push('{"a":3}'));
        await page.getByRole('button', {name: '残っているJSONの文字列を、値に変える…'}).click();
        await page.getByText('3項目のうち1項目').waitFor();
        await page.getByRole('button', {name: '切り替える', exact: true}).click();
        await page.getByRole('button', {name: '残っているJSONの文字列を、値に変える…'}).waitFor({state: 'detached'});
        assert.deepEqual(await value(page, 'both'), [{a: 1}, {a: 2}, {a: 3}]);
    });
    run('on a small screen the whole switch can be reached', async page => {
        await page.setViewportSize({width: 390, height: 520});
        await page.evaluate(() => { (window as any).code({loaded: false}); document.querySelector<HTMLElement>('#host')!.style.height = '520px'; });
        await show(page, 'scores');
        await page.locator('.schema summary', {hasText: '項目の持ち方'}).click();
        await page.getByRole('button', {name: '値のままに切り替える…'}).click();
        const button = page.getByRole('button', {name: '切り替える', exact: true});
        await button.scrollIntoViewIfNeeded();
        const box = (await button.boundingBox())!;
        assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 520, JSON.stringify(box));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390));
        if (process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT.replace('.png', '-small.png')});
        await button.click();
        await page.locator('.schema summary', {hasText: /値のまま$/}).waitFor();
        await page.locator('.schema summary', {hasText: '型の宣言'}).click();
        await page.getByRole('button', {name: '推定した型で宣言する…'}).click();
    });
    run('an extension that is too old or missing leaves the list as it was', async page => {
        for (const [given, reason] of [[{old: true}, '0.4.0以降'], [{fail: 'denied'}, 'denied']] as const) {
            await page.evaluate(options => (window as any).code(options), given);
            await show(page, 'scores');
            const before = await value(page, 'scores');
            await page.locator('.schema summary', {hasText: '項目の持ち方'}).click();
            await page.getByRole('button', {name: '値のままに切り替える…'}).click();
            await page.getByRole('button', {name: '切り替える', exact: true}).click();
            await page.locator('.notice', {hasText: reason}).waitFor();
            assert.deepEqual(await value(page, 'scores'), before);
            assert.ok(await page.getByRole('button', {name: '元に戻す'}).isDisabled());
        }
    });
    run('a long list draws what is in sight, and a full list takes no more', async page => {
        await show(page, 'log');
        assert.ok(await page.locator('.row').count() < 60);
        await page.locator('.grid').evaluate(element => { element.scrollTop = element.scrollHeight; });
        await page.locator('.row', {hasText: '10000'}).waitFor();
        await show(page, 'full');
        await page.getByRole('button', {name: '行を追加'}).click();
        await page.getByRole('status').waitFor();
        assert.equal((await value(page, 'full')).length, 200000);
    });
    run('the language follows the editor, and a removed variable is reported once', async page => {
        await show(page, 'maze');
        await page.evaluate(() => { (window as any).locale = 'en'; });
        await page.getByRole('button', {name: 'Add row'}).waitFor();
        await page.evaluate(() => (window as any).remove('maze'));
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => (window as any).gone), 1);
    });
}
