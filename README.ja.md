# turbowarp-plus-editor-variable-table

[English](README.md) | 日本語

TurboWarp Plus Editor で、オブジェクトや配列を入れたリスト変数を、表またはツリーで編集するパッケージです。

## できること

- **表**：1項目を1行に並べます。オブジェクトのリストではプロパティが列になり、2次元配列では位置が列になります。並べ替えと絞り込みは表示だけを変え、リストの順番は変えません。
- **ツリー**：入れ子の値、3次元以上の配列、形のそろわない値を編集します。表で `[2]` や `{3}` のセルを押すと、ツリーの該当箇所が開きます。
- **値の種類**：セルの種類（文字列・数値・真偽・null など）を保って編集します。キーがないこと、null、空の文字列を区別して表示します。
- **実行中の作品**：値の変化を追います。編集中の項目が変わったときは、上書きするか今の値を残すかを選びます。元に戻す操作は、対象の項目が変わっていないときだけ行います。
- **読めない項目**：JSONとして読めない項目と、読み込むと丸められる大きな整数を含む項目は、元の文字列のまま残します。

## 値の持ち方

リストの1項目に、オブジェクトや配列を1つ入れます。項目の持ち方は `Storage` だけが知っていて、表・ツリー・編集の処理は知りません。

| `Storage` | 1項目 | 文字との区別 |
|---|---|---|
| `jsonText` | JSONの文字列。本家Scratchでも開ける | `{"a":1}` という文字は、オブジェクトとして読む |
| `native` | オブジェクトや配列そのもの | 文字は、いつも文字のまま |

使う方式は、次の順に決まります。

1. `storage` に渡したもの
2. 拡張の `getListStorage(targetId, listId)` が返す `'json-text'` か `'native'`（`vm.runtime.ext_*` から探す。[Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.4.0 以降のブロック「[LIST] の項目を [STORAGE] 持つ」がこれに当たります）
3. どちらもなければ、項目の今の持ち方。編集した項目は元の持ち方のまま、新しい項目は、値そのものがあってJSONの文字列がないリストでは `native`、それ以外は `jsonText` にする

`native` で書く値は `holdValue(value)` で作ります。Scratchのブロックが文字として扱うと、`[object Object]` ではなくJSONになります。この性質は保存に含まれないので、作品を読み込んだ後は付け直しが必要です。分身や別のリストと共有されるため、値は凍結しています。書き換えるときは、新しい値に置き換えてください。`convert(items, from, to)` で相互に変換できます。

### 持ち方を切り替える

表の下の「項目の持ち方」を開くと、今の持ち方が分かり、もう一方に切り替えられます。変わる項目の数、例、読めずに残る項目、加えるか変えるブロックを見せ、「切り替える」を押すまで作品は変わりません。

- リストを持つスプライトかステージに持ち方のブロックがあれば、その選択を変えます。なければコードの一番上に置きます。何も指定していないリストをJSONの文字列にするときは、ブロックは要りません。
- 値のままのリストに残っているJSONの文字列は、まとめて値に変えられます。
- 「元に戻す」1回で、項目とブロックの両方が戻ります。どちらかがその後に書き換えられていれば、何も変えません。
- Named Values 0.4.0 以降が要ります。作品にないときの読み込み方と、失敗したときの扱いは、下の「表から宣言を作る」と同じです。
- `storage` を渡したときと、`vm` に `shareBlocksToTarget` がないときは出ません。

## 使い方

```ts
import {mountVariableTable} from '@kubohiroya/turbowarp-plus-editor-variable-table';

const table = mountVariableTable(element, {vm, targetId, variableId, getLocale, onGone: closeTab});
table.dispose();
```

`element` には高さが必要です。スタイルは `element` の中に入れるので、別ウィンドウでもそのまま表示されます。`onGone` は、変数かスプライトがなくなったときに一度だけ呼びます。

`ListEditor` はVMにつながない React コンポーネントです。`./model` はDOMもVMも使わない変換と編集の処理です。

## 型の宣言

`mountVariableTable` は、`vm.runtime` の `ext_` で始まる拡張に `getListDeclaration(targetId, listId)` があれば、リストの宣言をそこから読みます。[Named Values](https://github.com/kubohiroya/turbowarp-named-values) 0.3.0 以降のブロック「[LIST] の各項目は Schema [SCHEMA] に従う」がこれに当たります。

- 宣言と合わない値に、表とツリーで印を付けます。値の代入は止めません。
- 項目のないリストでも、宣言したプロパティを列に出します。新しい行は、必須のキーを空の値で作ります。
- SchemaをJSONで直接書いた宣言は、Named Functions がなくても読みます。名前で指定した宣言には Named Functions が必要です。
- Schema を読み取れないときは、理由を出し、中身から推定した型に戻します。
- `enum` か `const` で値を挙げたセルは、メニューから選びます。必須でないキーは「キーなし」も選べます。今の値が選択肢になければ、選び直すまで書き換えません。「ほかの値を入力…」を選ぶと、今まで通り自由に入力できます。
- 使うキーワードは `type`、`properties`、`required`、`additionalProperties`、`items`、`enum`、`const`、`minimum`、`maximum`、`minLength`、`maxLength`、`minItems`、`maxItems` です。
- リストの項目そのものが数値や真偽の場合は、`5` のような文字列も数値として扱います。ブロックがリストに文字列で入れるためです。

### 表から宣言を作る

宣言のないリストでは、表の下の「型の宣言」を開くと、中身から推定した型で宣言を作れます。型、作るブロック、置き場所を見せ、「宣言を作る」を押すまで作品は変わりません。

- ブロックは、リストを持つスプライトかステージのコードの一番上に置きます。SchemaはJSONでブロックに直接書くので、Named Functions は要りません。
- 作品に Named Values がなければ、`catalog` に渡した一覧（`read(signal)` が `{catalog: {extensions: [{id, url}]}}` を返すもの）から場所を探して読み込みます。渡さない場合は、先に作品へ加えておく必要があります。
- 「元に戻す」でブロックを消します。ブロックが書き換えられたか、ほかのブロックとつながっていれば消しません。
- 作れなかったときは理由を出し、ブロックを残しません。
- 宣言のブロックを置いた作品は、本家Scratchでは開けません。標準のTurboWarpで開くには、拡張のコードを作品に `data:` として埋め込みます。確認の画面にも出します。

`vm` に `shareBlocksToTarget` がなければ、この操作は出ません。

## 開発

Node.js 26 で `npm ci`、`npm test`、`npm run test:browser` を実行します。ブラウザーのテストは React 16.14 と 18 の両方で行います。

表の並べ替えと絞り込みには TanStack Table 8 を使います。9 の React 版は React 18 以上が必要で、scratch-gui の React 16 では使えません。

## ライセンス

MPL-2.0
