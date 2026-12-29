// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makeDeclaration, namedValues, placeFor, removeDeclaration, saysStorage, sayStorage, unsayStorage, type Block, type DeclaringTarget} from '../dist/declare.js';
import {inferSchema} from '../dist/model.js';
import {readSchema} from '../dist/read-schema.js';

const block = (id: string, more: Partial<Block> = {}): Block => ({id, opcode: 'event_whenflagclicked', topLevel: true, shadow: false,
    parent: null, next: null, inputs: {}, fields: {}, x: 0, y: 0, ...more});
function project({loaded = true, reads = true, load = async (_urls: Record<string, string>) => {}} = {}) {
    const _blocks: Record<string, Block | undefined> = {hat: block('hat', {x: 100, y: 30})};
    const edits: object[] = [];
    const target: DeclaringTarget = {id: 'cat', blocks: {_blocks, deleteBlock(id) {
        for (const input of Object.values(_blocks[id]?.inputs ?? {})) { delete _blocks[input!.block!]; delete _blocks[input!.shadow!]; }
        delete _blocks[id];
    }, blocklyListen(event) {
        edits.push(event.toJson());
        if (event.type === 'delete') this.deleteBlock(event.blockId);
        else _blocks[event.blockId]!.fields[event.name]!.value = event.newValue;
    }}, comments: {}};
    const targets: Record<string, DeclaringTarget> = {cat: target};
    let shown = 0;
    let made = 0;
    const vm = {runtime: {getTargetById: (id: string) => targets[id]}, editingTarget: {id: 'cat'}, extensionManager: {isExtensionLoaded: () => loaded},
        async shareBlocksToTarget({blocks, extensionURLs}: {blocks: Block[]; extensionURLs: Record<string, string>}, id: string) {
            await load(extensionURLs);
            const rename = (old: string | null) => old && `${old}#${made}`;
            made++;
            for (const item of structuredClone(blocks)) {
                item.id = rename(item.id)!;
                item.parent = rename(item.parent);
                for (const input of Object.values(item.inputs)) { input!.block = rename(input!.block); input!.shadow = rename(input!.shadow); }
                targets[id].blocks!._blocks[item.id] = item;
            }
        },
        refreshWorkspace() { shown++; }};
    const text = '{"type":"number"}';
    const request = {vm, targetId: 'cat', list: {id: 'L', name: '点数'}, kind: 'type' as const, text, isRead: () => reads};
    const declaring = () => Object.values(_blocks).filter(item => item?.opcode === `${namedValues}_declareList`) as Block[];
    return {vm, targets, target, edits, blocks: _blocks, request, declaring, shown: () => shown};
}

test('the block names the list and the schema, above the scripts, and goes away again', async () => {
    const {blocks, request, declaring, shown} = project();
    assert.equal(await makeDeclaration(request), undefined);
    const [made] = declaring();
    assert.deepEqual([made.x, made.y, made.topLevel], [100, -90, true]);
    assert.deepEqual(blocks[made.inputs.LIST!.block!]!.fields.LIST, {name: 'LIST', id: 'L', value: '点数', variableType: 'list'});
    assert.equal(blocks[made.inputs.SCHEMA!.block!]!.fields.TEXT!.value, request.text);
    assert.equal(shown(), 1);
    assert.deepEqual(await makeDeclaration(request), {failed: 'exists'});
    assert.equal(removeDeclaration(request), true);
    assert.deepEqual(Object.keys(blocks), ['hat']);
    assert.equal(removeDeclaration(request), true);
});
test('a declaration that was edited or has blocks attached is left alone', async () => {
    const {blocks, request, declaring} = project();
    await makeDeclaration(request);
    const [made] = declaring();
    made.next = 'hat';
    assert.equal(removeDeclaration(request), false);
    made.next = null;
    blocks[made.inputs.SCHEMA!.block!]!.fields.TEXT!.value = 'Player';
    assert.equal(removeDeclaration(request), false);
    assert.equal(declaring().length, 1);
});
test('the extension is looked up only while it is missing, and a failure leaves nothing', async () => {
    let read = 0;
    const listing = (extensions: unknown) => ({read: async () => { read++; return {catalog: {extensions}}; }});
    const catalog = listing([{id: 'other', url: 'https://example.com/other.js'}, {id: namedValues, url: 'https://example.com/values.js'}]);
    await makeDeclaration({...project().request, catalog});
    assert.equal(read, 0);
    let urls: unknown;
    const missing = project({loaded: false, load: async given => { urls = given; }});
    assert.equal(await makeDeclaration({...missing.request, catalog}), undefined);
    assert.deepEqual(urls, {[namedValues]: 'https://example.com/values.js'});
    for (const none of [undefined, listing([]), listing(undefined), listing([null, {id: namedValues}])]) {
        assert.deepEqual(await makeDeclaration({...project({loaded: false}).request, catalog: none}), {failed: 'extension'});
    }
    const offline = {read: async () => { throw new Error('offline'); }};
    assert.deepEqual(await makeDeclaration({...project({loaded: false}).request, catalog: offline}), {failed: 'extension', reason: 'offline'});
    const denied = project({loaded: false, load: async () => { throw new Error('denied'); }});
    assert.deepEqual(await makeDeclaration({...denied.request, catalog}), {failed: 'extension', reason: 'denied'});
    const sandboxed = project({reads: false});
    assert.deepEqual(await makeDeclaration(sandboxed.request), {failed: 'unread'});
    assert.deepEqual([denied, sandboxed].map(({blocks}) => Object.keys(blocks)), [['hat'], ['hat']]);
});
test('the place is above scripts and free comments', () => {
    assert.deepEqual(placeFor({id: 'a'}), {x: 40, y: 40});
    assert.deepEqual(placeFor({id: 'a', blocks: {_blocks: {a: block('a', {x: '10', y: '500'}), b: block('b', {topLevel: false, y: -900})}, deleteBlock() {}},
        comments: {c: {blockId: null, x: 60, y: 200}, d: {blockId: 'a', x: 0, y: -700}}}), {x: 10, y: 80});
});
test('a guessed type is always one that can be declared', () => {
    for (const values of [['a'], [1, true, null], [{a: 1, b: [1, 'x']}, {a: null}], [[[1, 2]], [[]]], [{}], [[]], [{__proto__x: {c: []}}]]) {
        assert.ok(readSchema(JSON.stringify(inferSchema(values as never)))?.schema, JSON.stringify(values));
    }
});
test('how a list is held is said with a new block or the one there, and taken back', async () => {
    const {blocks, request, shown, edits} = project();
    const says = (id: string) => ({...request, text: id});
    const holding = () => Object.values(blocks).filter(item => item?.opcode === `${namedValues}_holdList`) as Block[];
    const made = await sayStorage(says('native'));
    assert.deepEqual(made, {made: true});
    assert.equal(holding()[0].fields.STORAGE!.value, 'native');
    assert.equal(blocks[holding()[0].inputs.LIST!.block!]!.fields.LIST!.id, 'L');
    assert.equal(saysStorage(request), true);
    const changed = await sayStorage(says('json-text'));
    assert.deepEqual(changed, {before: [{id: holding()[0].id, value: 'native'}]});
    assert.deepEqual([holding().length, holding()[0].fields.STORAGE!.value, shown()], [1, 'json-text', 2]);
    assert.equal(unsayStorage(says('native'), made as {made: true}), false);
    assert.equal(unsayStorage(says('json-text'), changed as never), true);
    assert.equal(unsayStorage(says('json-text'), changed as never), false);
    assert.deepEqual(await sayStorage({...says('json-text'), isRead: () => false}), {failed: 'unread'});
    assert.equal(holding()[0].fields.STORAGE!.value, 'native');
    assert.equal(unsayStorage(says('native'), made as {made: true}), true);
    assert.deepEqual([Object.keys(blocks), saysStorage(request)], [['hat'], false]);
    // Other tabs with the project get these.
    const holdId = (changed as {before: {id: string}[]}).before[0].id;
    assert.deepEqual(edits[0], {type: 'change', blockId: holdId, element: 'field', name: 'STORAGE', oldValue: 'native', newValue: 'json-text'});
    const last = edits.at(-1) as {type: string; blockId: string; ids: string[]};
    assert.deepEqual([last.type, last.blockId, last.ids.length], ['delete', holdId, 3]);
    // A declared type is another block.
    await makeDeclaration(request);
    assert.equal(saysStorage(request), false);
});
