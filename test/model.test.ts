import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../dist/model.js';
import type {ListItem} from '../src/model.ts';
const d = (items: ListItem[]) => items.map(m.jsonText.decode);
test('decode keeps Scratch values and unreadable text', () => {
    assert.deepEqual(m.jsonText.decode('3'), {ok: true, value: '3'});
    assert.deepEqual(m.jsonText.decode(3), {ok: true, value: 3});
    assert.equal(m.jsonText.decode('{bad').ok, false);
    assert.deepEqual(m.jsonText.decode('{"id":12345678901234567890}'), {ok: false, text: '{"id":12345678901234567890}', reason: 'precision'});
    assert.equal(m.jsonText.decode('{"id":"12345678901234567890"}').ok, true);
});
test('kinds', () => {
    assert.equal(m.inferKind(d(['{"a":1}', '{"b":[1]}'])), 'objects');
    assert.equal(m.inferKind(d(['[1,2]', '[3]'])), 'matrix');
    assert.equal(m.inferKind(d(['[[1],[2]]'])), 'nested');
    assert.equal(m.inferKind(d(['a', 3])), 'scalars');
    assert.equal(m.inferKind(d(['a', '{"a":1}'])), 'mixed');
    assert.deepEqual(m.columnKeys(d(['{"a":1}', '{"b":1,"a":2}']), 'objects'), ['a', 'b']);
});
test('setAt copies, deletes, fills and keeps __proto__ plain', () => {
    const v = JSON.parse('{"a":{"b":[1,2]},"__proto__":5}');
    assert.equal(JSON.stringify(m.setAt(v, ['a', 'b', 1], 9)), '{"a":{"b":[1,9]},"__proto__":5}');
    assert.equal(JSON.stringify(m.setAt(v, ['__proto__'], 6)), '{"a":{"b":[1,2]},"__proto__":6}');
    assert.equal(JSON.stringify(m.setAt(v, ['a'], undefined)), '{"__proto__":5}');
    assert.deepEqual(v.a.b, [1, 2]);
    assert.deepEqual(m.setAt([1], [3], 4), [1, null, null, 4]);
    assert.equal(m.getAt({}, ['toString']), undefined);
    assert.equal(m.getAt([1], ['length']), undefined);
});
test('input keeps the type of the cell', () => {
    assert.equal(m.parseInput('012', 'string'), '012');
    assert.equal(m.parseInput('１２', 'number'), 12);
    assert.equal(m.parseInput('', 'number'), undefined);
    assert.equal(m.parseInput('x', 'number'), undefined);
});
test('schema and new rows', () => {
    const s = m.inferSchema([{a: 1, b: 'x'}, {a: null}]);
    assert.deepEqual(s, {type: 'object', properties: {a: {type: ['number', 'null']}, b: {type: 'string'}}, required: ['a']});
    assert.deepEqual(m.emptyValue(s), {a: 0});
    assert.equal(m.fits('x', s.properties!.a, true), false);
    assert.equal(m.fits(undefined, s.properties!.b, false), true);
    assert.deepEqual(m.emptyValue(m.inferSchema([[1, 2]]), 2), [0, 0]);
});
test('undo refuses when the items changed', () => {
    const op = {index: 1, removed: ['b'], inserted: ['B', 'c']};
    const {same} = m.jsonText;
    const next = m.applySplice(['a', 'b'], op, same)!;
    assert.deepEqual(next, ['a', 'B', 'c']);
    assert.deepEqual(m.applySplice(next, m.invert(op), same), ['a', 'b']);
    assert.equal(m.applySplice(['a', 'X', 'c'], m.invert(op), same), undefined);
    assert.equal(m.applySplice(['a'], {index: 1, removed: ['z'], inserted: []}, same), undefined);
});
test('plan B gives the same view, and both convert to each other', () => {
    const text: ListItem[] = ['{"a":1,"b":[1,{"c":null}]}', '[1,2]', 'x', 3, '{bad'];
    const held = m.convert(text, m.jsonText, m.native);
    assert.deepEqual(held, [{a: 1, b: [1, {c: null}]}, [1, 2], 'x', 3, '{bad']);
    assert.deepEqual(m.convert(held, m.native, m.jsonText), text);
    assert.deepEqual(held.slice(0, 4).map(m.native.decode), text.slice(0, 4).map(m.jsonText.decode));
    const op = {index: 0, removed: [{a: 1}], inserted: [m.setAt({a: 1}, ['a'], 2)]};
    const shared = [{a: 1}];
    assert.deepEqual(m.applySplice(shared, op, m.native.same), [{a: 2}]);
    assert.deepEqual(shared, [{a: 1}]);
    assert.equal(m.applySplice([{a: 5}], op, m.native.same), undefined);
});

test('a held value is its JSON where a block of Scratch needs text, and is saved as it was', () => {
    const value = {toString: 'x', a: [1, {b: null}], __proto__x: true};
    const item = m.holdValue(value) as typeof value;
    assert.equal(`${item}`, JSON.stringify(value));
    assert.equal([item.a, 'x'].join(' '), '[1,{"b":null}] x');
    assert.equal(JSON.stringify([item]), JSON.stringify([value]));
    assert.deepEqual(Object.keys(item), Object.keys(value));
    assert.equal(+(m.holdValue([7]) as unknown as number), NaN);
    assert.ok(Object.isFrozen(item) && Object.isFrozen(item.a) && !Object.isFrozen(value));
    assert.equal(m.holdValue(item), item);
    assert.equal(m.holdValue('{"a":1}'), '{"a":1}');
});
test('an item stays held as it was, and new items follow the list', () => {
    const written = (items: ListItem[], value: Json, item?: ListItem) => m.guessStorage(items).encode(value, item);
    const text = '{"a":1}', value = {a: 1}, next = {a: 2};
    assert.deepEqual([written([text], next, text), written([text], next)], ['{"a":2}', '{"a":2}']);
    assert.deepEqual([written([value, 'x'], next, value), written([value, 'x'], next), written([value, 'x'], next, 'x')], [next, next, next]);
    // Both in one list: each stays, and new items are the text that Scratch can use.
    assert.deepEqual([written([text, value], next, text), written([text, value], next, value), written([text, value], next)], ['{"a":2}', next, '{"a":2}']);
    assert.equal(written([], next), '{"a":2}');
    assert.deepEqual(m.guessStorage([value, text]).decode(text), {ok: true, value});
    assert.deepEqual(m.native.decode(text), {ok: true, value: text}, 'text is only text once the project says that values are held');
});

const player: m.Schema = {type: 'object', additionalProperties: false, required: ['name', 'score'], properties: {
    name: {type: 'string', minLength: 1}, score: {type: 'integer', minimum: 1, maximum: 100}, team: {enum: ['red', 'blue']},
    tags: {type: 'array', items: {type: 'string'}, maxItems: 2}}};
test('a value that does not fit says why, and marks what holds it', () => {
    const item = {name: '', score: 1.5, team: 'green', tags: ['a', 2], extra: null};
    const at = (...path: m.Path) => m.misfitAt(item, player, path);
    assert.deepEqual([at('name'), at('score'), at('team'), at('tags'), at('tags', 0), at('tags', 1), at('extra'), at()],
        ['value', 'type', 'value', 'inside', undefined, 'type', 'undeclared', 'inside']);
    assert.equal(m.misfitAt({name: 'A'}, player, ['score']), 'missing');
    assert.equal(m.misfitAt({name: 'A'}, player, ['team']), undefined);
    assert.equal(m.misfitAt({name: 'A'}, player), 'inside');
    assert.equal(m.misfitAt({name: 'A', score: 101}, player, ['score']), 'value');
    assert.equal(m.misfitAt({name: 'A', score: 5, tags: ['a', 'b', 'c']}, player, ['tags']), 'value');
    assert.equal(m.misfitAt({name: 'A', score: 5, tags: ['a']}, player), undefined);
    assert.equal(m.misfitAt([1, 2, 3], {type: 'array', maxItems: 2}), 'value');
    assert.equal(m.misfitAt(item, undefined), undefined);
});
test('text that a block put into a list fits a number, but text inside an object does not', () => {
    assert.equal(m.misfitAt('5', {type: 'number'}), undefined);
    assert.equal(m.misfitAt('5.5', {type: 'integer'}), 'type');
    assert.equal(m.misfitAt('500', {type: 'number', maximum: 100}), 'value');
    assert.equal(m.misfitAt('true', {type: 'boolean'}), undefined);
    assert.equal(m.misfitAt('x', {type: 'number'}), 'type');
    assert.equal(m.misfitAt({n: '5'}, {properties: {n: {type: 'number'}}}, ['n']), 'type');
});
test('a declared schema gives an empty list its columns and new rows their values', () => {
    assert.deepEqual(m.emptyValue(player), {name: '', score: 1});
    assert.deepEqual(m.emptyValue({enum: ['red']}), 'red');
    assert.equal((m.emptyValue({type: 'array', minItems: 1e9, items: {type: 'number'}}) as unknown[]).length, 1000);
    assert.deepEqual(m.columnKeys([], 'objects', player), ['name', 'score', 'team', 'tags']);
    assert.deepEqual(m.columnKeys([{ok: true, value: {z: 1, score: 2}}], 'objects', player), ['name', 'score', 'team', 'tags', 'z']);
    const row: m.Schema = {type: 'array', minItems: 2, items: {type: 'number'}};
    assert.deepEqual([m.schemaKind(player), m.schemaKind(row), m.schemaKind({type: 'array', items: row}), m.schemaKind(undefined)],
        ['objects', 'matrix', 'nested', 'scalars']);
    assert.deepEqual(m.columnKeys([], 'matrix', row), [0, 1]);
});

test('listed values make a menu that starts at the value there now', () => {
    const at = (item: m.Json, path: m.Path, schema: m.Schema = player) => {
        const menu = m.choicesAt(item, schema, path);
        return menu && [menu.choices.map(choice => choice.kind === 'value' ? choice.value : choice.kind), menu.current];
    };
    assert.deepEqual(at({team: 'blue'}, ['team']), [['red', 'blue', 'missing'], 1]);
    assert.deepEqual(at({}, ['team']), [['red', 'blue', 'missing'], 2]);
    assert.deepEqual(at({team: 'green'}, ['team']), [['keep', 'red', 'blue', 'missing'], 0]);
    assert.equal(at({name: 'A'}, ['name']), undefined);
    const needed: m.Schema = {required: ['a'], properties: {a: {enum: [1, '1', null]}, b: {const: 5}}};
    assert.deepEqual(at({a: '1'}, ['a'], needed), [[1, '1', null], 1]);
    assert.deepEqual(at({}, ['a'], needed), [['keep', 1, '1', null], 0]);
    assert.deepEqual(at({b: 5}, ['b'], needed), [[5, 'missing'], 0]);
    assert.deepEqual(at([1, 9], [1], {items: {enum: [0, 1]}}), [['keep', 0, 1], 0]);
    assert.deepEqual(at('2', [], {type: 'number', enum: [1, 2]}), [[1, 2], 1]);
    assert.deepEqual(at('x', [], {type: 'number', enum: [1, 2]}), [['keep', 1, 2], 0]);
});
test('switching how items are held tells what changes, and goes back', () => {
    const items = ['{"a":1}', {b: [2]}, 'x', 3, '{"bad":', '[12345678901234567890]', null, '[1, 2]'] as m.ListItem[];
    const values = m.switchTo(items, 'native');
    assert.deepEqual([values.items, values.changed, values.unread], [[{a: 1}, {b: [2]}, 'x', 3, '{"bad":', '[12345678901234567890]', null, [1, 2]], 2, 2]);
    const texts = m.switchTo(items, 'json-text');
    assert.deepEqual([texts.items, texts.changed, texts.alike], [['{"a":1}', '{"b":[2]}', 'x', 3, '{"bad":', '[12345678901234567890]', 'null', '[1, 2]'], 2, 2]);
    const splice = m.spliceBetween(items, texts.items)!;
    assert.deepEqual([splice.index, splice.removed.length], [1, 6]);
    assert.deepEqual(m.applySplice(texts.items, m.invert(splice), m.native.same), items);
    assert.equal(m.spliceBetween(items, items), undefined);
});
