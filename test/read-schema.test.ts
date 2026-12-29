import test from 'node:test';
import assert from 'node:assert/strict';
import {readSchema} from '../dist/read-schema.js';
test('JSON is a schema or says why not, and other text is a name', () => {
    assert.deepEqual(readSchema('{"type":["integer","null"],"enum":[1,null]}'), {schema: {type: ['integer', 'null'], enum: [1, null]}});
    assert.equal(readSchema('Player@1.0.0'), undefined);
    assert.equal(readSchema(''), undefined);
    const error = (text: string) => (readSchema(text) as {error: string}).error;
    assert.equal(error('{"type":'), 'schema must be valid JSON');
    assert.equal(error('[1]'), 'schema must be a JSON object');
    assert.match(error('{"properties":{"a":{"type":"text"}}}'), /^schema\.properties\.a\.type/);
    assert.equal(error('{"items":[]}'), 'schema.items must be a JSON Schema object');
    assert.equal(error('{"enum":[]}'), 'schema.enum must be a non-empty array');
    assert.equal(error('{"minItems":3,"maxItems":2}'), 'schema.minItems cannot exceed maxItems');
});
