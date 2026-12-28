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
