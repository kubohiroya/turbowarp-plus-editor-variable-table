# turbowarp-plus-editor-variable-table

English | [日本語](README.ja.md)

Edits a list variable that holds objects or arrays as a table or a tree, for TurboWarp Plus Editor.

## What it does

- **Table**: one row for each item. The columns are the properties of a list of objects, or the positions of a 2D array. Sorting and filtering change the view only, never the order of the list.
- **Tree**: for nested values, arrays of three or more dimensions, and values of uneven shape. Pressing a `[2]` or `{3}` cell of the table opens that place in the tree.
- **Types**: a cell keeps its type (text, number, boolean, null and so on). A missing key, null and empty text look different.
- **Running projects**: the values are followed. When the item being edited changes, you choose to overwrite it or keep it. Undo works only while the items it would change are as you left them.
- **Unreadable items**: an item that is not JSON, or holds an integer that reading would round, stays as its original text.

## How values are held

One item of the list holds one object or array. Only a `Storage` knows how; the table, the tree and the edits do not.

| `Storage` | One item | Text and data |
|---|---|---|
| `jsonText` | JSON text, which Scratch can open too | The text `{"a":1}` is read as an object |
| `native` | The object or array itself | Text is only ever text |

Which one is used:

1. The `storage` option
2. `'json-text'` or `'native'` from `getListStorage(targetId, listId)` of an extension, found on `vm.runtime.ext_*`. The block `hold the items of [LIST] as [STORAGE]` of [Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.4.0 or later does this
3. Otherwise, how the items are held now. An edited item stays held as it was. A new item is held with `native` in a list that has values and no JSON text, and with `jsonText` in any other

`native` writes values made with `holdValue(value)`: where a block of Scratch needs text, such a value is its JSON instead of `[object Object]`. That is not saved, so it has to be added again after a project loads. The value is frozen, because clones and other lists share it; replace it to change it. `convert(items, from, to)` converts either way.

### Switching

“Items are held as” below the table tells how the list holds its items, and switches to the other way. It shows how many items change, an example, what cannot be read and stays, and the block that is added or changed. Nothing changes before “Switch” is pressed.

- A block for this in the sprite or stage that has the list is changed. Otherwise a new one is put at the top of its code. A list that says nothing needs no block to become JSON text.
- JSON text that is left in a list of values can be turned into values together.
- One undo puts back both the items and the block. If either was changed since, nothing is.
- This needs Named Values 0.4.0 or later. How it is added, and what happens on failure, is the same as for a declaration below.
- It is not shown when `storage` is given or `vm` has no `shareBlocksToTarget`.

## Usage

```ts
import {mountVariableTable} from '@kubohiroya/turbowarp-plus-editor-variable-table';

const table = mountVariableTable(element, {vm, targetId, variableId, getLocale, onGone: closeTab});
table.dispose();
```

`element` needs a height. The styles go inside `element`, so it also works in a separate window. `onGone` is called once when the variable or its sprite no longer exists.

`ListEditor` is a React component with no VM. `./model` holds the conversions and edits, with neither DOM nor VM.

## Declared types

`mountVariableTable` reads what a project declares for the list from an extension on `vm.runtime`, under a name that starts with `ext_`, with a method `getListDeclaration(targetId, listId)`. [Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.3.0 and later has it, for its block `each item of [LIST] follows schema [SCHEMA]`.

- Values that do not fit are marked in the table and the tree. They can still be entered.
- An empty list shows the declared properties as columns. A new row gets its required keys with empty values.
- A schema written as JSON is read without Named Functions too. One given by name needs that extension.
- When the schema cannot be read, the reason is shown and the type is guessed from the items.
- A cell whose values are listed with `enum` or `const` is chosen from a menu, with “No key” for a key that is not required. A value outside the choices stays until you pick another. “Enter another value…” lets you type freely as before.
- The keywords are `type`, `properties`, `required`, `additionalProperties`, `items`, `enum`, `const`, `minimum`, `maximum`, `minLength`, `maxLength`, `minItems` and `maxItems`.
- Where the items themselves are numbers or booleans, text such as `5` counts as one, since blocks put text into a list.

### Making a declaration from the table

For a list without a declaration, open "Declared type" below the table to declare the type guessed from the items. It shows the type, the block and its place, and changes nothing until "Make the declaration" is pressed.

- The block goes to the top of the code of the sprite or stage that has the list. The schema is written in it as JSON, so Named Functions is not needed.
- When the project does not have Named Values, it is found in the `catalog` option, whose `read(signal)` gives `{catalog: {extensions: [{id, url}]}}`. Without that option, add the extension to the project first.
- "Undo" removes the block, unless it was edited or is attached to other blocks.
- When the block cannot be made, the reason is shown and no block is left.
- Scratch cannot open a project with a declaration block. The standard TurboWarp needs the code of the extension inside the project as `data:`. This is shown before it is made.

Without `shareBlocksToTarget` on the `vm`, this is not offered.

## Development

Run `npm ci`, `npm test` and `npm run test:browser` with Node.js 26. The browser tests run on both React 16.14 and 18.

Sorting and filtering use TanStack Table 8. The React version of 9 needs React 18, while scratch-gui uses React 16.

## License

MPL-2.0
