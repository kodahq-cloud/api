import { HelpLocaleFactory } from './types';

export const ja: HelpLocaleFactory = (mod) => ({
  ui: {
    title: 'Koda API ドキュメントとヘルプ',
    subtitle: 'Koda API での API テストのガイド、ショートカット、ヒント',
    searchPlaceholder: 'ヘルプトピックを検索...',
    escToClose: 'ESCで閉じる',
    fullscreen: '全画面表示',
    exitFullscreen: '全画面表示を終了',
    close: 'ヘルプを閉じる (Esc)',
    clearSearch: 'ヘルプ検索をクリア',
    results: (n) => `${n} 件の結果：`,
    noResults: '一致するヘルプトピックがありません',
    noResultsHint: 'REST、GraphQL、environment、cURL、ショートカットなど、別のキーワードをお試しください。',
  },
  tabs: {
    quickstart: 'クイックスタート',
    protocols: 'プロトコルとリクエスト',
    environments: '環境と変数',
    scripting: 'Pre-test と Tests',
    mock: 'モックサーバー',
    importexport: 'インポートとエクスポート',
    shortcuts: 'キーボードショートカット',
    faq: 'FAQ とヒント',
  },
  topics: {
    'qs-overview': {
      title: 'Koda API をはじめる',
      summary:
        'Koda API は、REST、GraphQL、gRPC、WebSocket API の整理・テスト・自動化を行う、API 開発・モック・テストの統合ツールです。',
      bullets: [
        'Projects Overview でプロジェクトを作成または選択すると、API リクエストのワークスペースが開きます。',
        'トップバーのアイコンから Project Activity、インポートとエクスポート、Cookies を開けます。リクエスト履歴、保存、コードスニペットはリクエスト名の横にあります。',
        `${mod}+P でいつでもコマンドパレットを開き、任意のリクエストやプロジェクトへすばやく移動できます。`,
      ],
    },
    'qs-guest': {
      title: 'ゲストモードとサインイン済みアカウント',
      summary:
        'アカウントなしでも、ゲストモードですぐに Koda API を使えます。コレクション、リクエスト、環境、履歴はすべてローカルの SQLite に保存されます。',
      bullets: [
        'ゲストモードは完全にオフラインで動作し、REST、GraphQL、gRPC、WebSocket、環境、Cookies、インポート/エクスポートに対応しています。',
        'アカウントでサインインすると、クラウド同期、チームワークスペース、プロジェクトチャット、メンバー招待が使えます。',
      ],
    },
    'qs-organize': {
      title: 'フォルダとリクエストの整理',
      summary: 'ネストしたフォルダ、ドラッグ＆ドロップでの並べ替え、複数選択操作で API コレクションを整理できます。',
      bullets: [
        'サイドバーの + ボタン、またはフォルダの右クリックから REST、GraphQL、gRPC、WebSocket リクエストを作成できます。',
        'リクエストやフォルダをドラッグ＆ドロップして並べ替えたり、別のフォルダへ移動したりできます。',
        `${mod}（または Shift）を押しながら複数選択し、右クリックで一括移動・一括削除できます。`,
        `未保存の変更はタブに黄色の点で表示されます。${mod}+S で保存します。`,
      ],
    },
    'proto-rest': {
      title: 'REST / HTTP リクエスト',
      summary:
        'GET、POST、PUT、PATCH、DELETE、HEAD、OPTIONS リクエストを送信し、クエリパラメータ、ヘッダー、認証、ボディを細かく制御できます。',
      bullets: [
        'Params：URL のクエリパラメータを対話的に追加でき、URL バーと常に同期されます。',
        'Authorization：Bearer Token、Basic Auth、API Key、OAuth/カスタムヘッダーに対応しています。',
        'Body：JSON（シンタックスハイライトと整形付き）、Form Data、URL-Encoded、XML、Raw テキストに対応しています。',
        'Pre-test と Tests：リクエスト送信前に実行する JavaScript と、レスポンス受信後に実行するアサーションを書けます。',
      ],
    },
    'proto-graphql': {
      title: 'GraphQL リクエスト',
      summary: 'GraphQL のクエリやミューテーションを JSON 変数と一緒に記述できます。',
      bullets: [
        '+ メニューまたは新規タブのプロトコル選択から GraphQL リクエストを作成します。',
        'GraphQL エンドポイントの URL を入力し、Query エディタにクエリを書き、Variables の JSON ペインで変数を渡します。',
      ],
    },
    'proto-grpc': {
      title: 'gRPC リクエスト',
      summary: 'JSON ペイロードとメタデータヘッダーで unary gRPC サービスを呼び出せます。',
      bullets: [
        'gRPC サーバーのホスト/ポート（例：localhost:50051）を設定し、.proto のサービスとメソッドを選択または読み込みます。',
        'JSON のリクエストメッセージを送信し、構造化された gRPC レスポンスとステータスコードを確認します。',
      ],
    },
    'proto-ws': {
      title: 'WebSocket 接続',
      summary: 'ws:// または wss:// エンドポイントに接続し、リアルタイムでメッセージをやり取りできます。',
      bullets: [
        'Connect をクリックして WebSocket セッションを開きます。',
        'テキストや JSON メッセージを送信し、送受信ログをリアルタイムで確認できます。',
      ],
    },
    'env-vars': {
      title: '環境と {{変数}} の使い方',
      summary: 'local、staging、production などの環境ごとに、再利用できる変数（base_url、token、api_key など）を定義します。',
      bullets: [
        'リクエストサイドバー上部のドロップダウンから、使用する環境を選択します。',
        'ドロップダウン横の調整アイコンをクリックすると、環境とキー・値の変数を作成・編集・削除できます。',
        '変数は二重の波かっこで参照します：{{base_url}}/users。',
        'URL バーの {{変数}} にカーソルを合わせると、現在の環境での値をプレビューできます。',
      ],
    },
    'env-cookies': {
      title: 'Cookie の管理',
      summary: 'API リクエスト用に保存された各ドメインの Cookie を確認・追加・編集・削除できます。',
      bullets: [
        'トップバーの Cookie アイコンをクリックして Cookies 管理を開きます。',
        'レスポンスヘッダー Set-Cookie で受け取った Cookie は自動的に保存され、以降の一致するリクエストで送信されます。',
      ],
    },
    'script-pretest': {
      title: 'Pre-test スクリプト（リクエスト前）',
      summary: 'Pre-test はリクエスト送信の直前に JavaScript を実行します。ヘッダー、URL、ボディ、変数の準備に使います。',
      bullets: [
        'ka.request.url、ka.request.method、ka.request.body（現在の値を読み取る）',
        'ka.request.setHeader(key, value) と ka.request.headers.add / upsert / remove / get',
        'ka.request.setUrl(url) と ka.request.setBody(文字列またはオブジェクト)',
        'ka.environment.get / set / has / unset / clear / toObject（ka.variables も同じように使えます）',
        'ka.sendRequest(...) で先に別のエンドポイントを呼び出せます。たとえばトークンの取得に使えます（「他のエンドポイントの呼び出し」を参照）。',
        'console.log / warn / error の出力はスクリプトログに表示されます。',
        'setTimeout / setInterval / clearTimeout / clearInterval を使えます。スクリプトは未完了のタイマーを待ちます。クリアされない interval は 30 秒の制限で停止します。',
      ],
    },
    'script-tests': {
      title: 'Tests スクリプト（レスポンス後）',
      summary: 'Tests はレスポンス受信後に JavaScript を実行します。レスポンスの確認や、後続リクエスト用の値の保存に使います。',
      bullets: [
        'ka.test("名前", function () { ... }) でチェックを 1 つ登録します。結果はレスポンスの Tests パネルに表示されます。',
        'ka.response.code / status / statusText / responseTime / responseSize / headers',
        'ka.response.json() と ka.response.text()',
        'ka.response.to.have.status(200) / header(名前, 値?) / body(テキスト?) / jsonBody(キー?)',
        'ka.environment.set("token", 値) で、後続のリクエスト用に値を現在の環境へ保存します。',
        'ここでも ka.sendRequest(...) を使えます。',
      ],
    },
    'script-expect': {
      title: 'ka.expect によるアサーション',
      summary: 'ka.expect(値) は ka.test の中で値をチェックします。.not を付けると任意のチェックを反転できます。',
      bullets: [
        '等価：.to.equal(x)、.to.eql(x)（深い比較）',
        '数値：.to.be.above(n) / below(n) / at.least(n) / at.most(n)',
        '型：.to.be.a("string") / an("array")、.to.be.true / false / null / undefined / empty',
        '内容：.to.include(x)、.to.match(/regex/)、.to.have.property(名前, 値?)、.to.have.lengthOf(n)',
        'レスポンス用ショートカット：ka.expect(ka.response).to.have.status(200) / header(名前, 値?)',
        '未対応：deep/nested のプロパティパス、oneOf、keys、to.be.ok、JSON スキーマ検証。',
      ],
    },
    'script-sendrequest': {
      title: '他のエンドポイントの呼び出し（ka.sendRequest）',
      summary:
        'ka.sendRequest は Pre-test または Tests スクリプトから別の HTTP リクエストを送信します。通常のリクエストと同じネイティブ HTTP クライアントを使います。',
      bullets: [
        'GET の場合は URL 文字列を、それ以外はオブジェクト { url, method, header, body } を渡します。',
        'header はオブジェクト { "Key": "value" } またはリスト [{ key, value }] で指定できます。',
        'body は文字列、{ mode: "raw", raw: "..." }、または { mode: "urlencoded", urlencoded: [{ key, value }] } で指定できます。',
        'URL、ヘッダー、ボディの {{変数}} は現在の環境の値に置き換えられます。',
        'await でレスポンスを受け取るか、Postman と同様にコールバック関数 (err, res) を渡します。',
        'レスポンスには code、status、statusText、headers、responseTime、responseSize、json()、text() があります。',
        '制限：1 スクリプトあたり sendRequest は 20 回まで、実行時間はリクエストを含めて 30 秒までです。',
        'スクリプトは分離されたサンドボックス（QuickJS）で実行され、アプリ、ファイル、localStorage、fetch、DOM にはアクセスできません。制限：1 スクリプトあたり 30 秒、メモリ 32 MB。',
      ],
    },
    'script-utils': {
      title: '暗号ヘルパーと Postman 互換性',
      summary: '署名や ID 生成用の組み込みヘルパーと、Postman スクリプトの扱いについて。',
      bullets: [
        'ka.crypto.uuid()、ka.crypto.sha256(テキスト)、ka.crypto.hmacSha256(メッセージ, キー)、ka.crypto.md5(テキスト)',
        'ka.crypto.base64Encode(テキスト) / base64Decode(テキスト)',
        'CryptoJS.SHA256 / HmacSHA256 / MD5（.toString() を呼び出す）、CryptoJS.enc.Base64.stringify / parse',
        'スクリプトでは ka. プレフィックスのみを使います。Postman スクリプト（pm.）はインポート時に ka. に変換され、Postman へのエクスポート時に pm. に戻ります。',
        '未対応：require() / 外部ライブラリ、globals とコレクション変数、setNextRequest、ka.response.cookies。',
      ],
    },
    'mock-setup': {
      title: 'リクエストごとのモックレスポンス設定',
      summary: '各リクエストには 200、400、500 など複数のモックレスポンスを設定できます。モックサーバーは 1 つ以上設定されたリクエストにのみ応答します。',
      bullets: [
        'サイドバーで REST または GraphQL のリクエストを右クリックし、「モックレスポンスを設定」を選択します。',
        'プリセット（200、201、400、401、404、500 など）からレスポンスを追加し、ステータスコード、ヘッダー、ボディ、必要に応じて遅延を設定します。',
        'リストの順番が優先度です。矢印で上下に移動でき、有効なレスポンスのうち最上位のものが返されます。',
        'レスポンスを無効にすると、残したまま返さないようにできます。モックはリクエストと一緒に保存され、他のリクエストデータと同様に同期されます。',
      ],
    },
    'mock-server': {
      title: 'ローカルモックサーバーの実行',
      summary: 'トップバーの dns アイコンからモックサーバーを開き、ポートを選んで Start Server を押します。',
      bullets: [
        'リストにはモックレスポンスがあるすべてのリクエストが表示されます。行をクリックするとそのモックを直接編集できます。',
        'パスは {{base_url}} などの {{変数}}、クエリ文字列、ホストを除いて照合されます。:id のセグメントは任意の値に一致します。',
        'X-Koda-Mock-Status: 400 または X-Koda-Mock-Name: <名前> を送ると、最優先ではなく特定のレスポンスを取得できます。',
        'サーバー実行中の変更はすぐに反映されます。モックのないリクエストは 404 を返します。',
      ],
    },
    'ie-import': {
      title: 'Postman コレクションと cURL のインポート',
      summary: '既存のコレクションやコマンドを数秒で Koda API に移行できます。',
      bullets: [
        'トップバーの「インポートとエクスポート」アイコンをクリックします。',
        'Postman Collection（v2.1 JSON）をインポートすると、フォルダ、リクエスト、ヘッダー、ボディ、スクリプトを取り込めます。',
        'cURL コマンドを Import cURL に貼り付けると、自動的に Koda API のリクエストに変換されます。',
      ],
    },
    'ie-export': {
      title: 'エクスポートとコード生成',
      summary: 'コレクションを共有したり、任意のリクエストからすぐに使えるクライアントコードを生成したりできます。',
      bullets: [
        '「インポートとエクスポート」パネルの Export Collection でプロジェクトのコレクションをエクスポートします。',
        'リクエスト内でリクエスト名の横にあるコードアイコンをクリックすると、cURL、Go、JavaScript（Fetch/Axios）、Python などのスニペットをコピーできます。',
      ],
    },
    'faq-shortcuts': {
      title: '基本のキーボードショートカット',
      summary: '組み込みのショートカットで、日々の API テスト作業をすばやく進められます。',
    },
    'faq-local-api': {
      title: 'localhost とプライベート API のテスト',
      summary: 'Koda API はネイティブのデスクトップランタイムから直接リクエストを実行するため、ブラウザの CORS 制限がありません。',
      bullets: [
        'http://localhost:8080、社内 LAN の IP、セルフホストのサービスを CORS エラーなしで呼び出せます。',
        '接続に失敗する場合は、対象サーバーが起動しているか、現在の環境の {{base_url}} が正しいかを確認してください。',
      ],
    },
    'faq-layout': {
      title: 'ワークスペースのレイアウトとテーマ',
      summary: '画面に合わせてペイン、サイドバーの幅、カラーテーマを調整できます。',
      bullets: [
        '左レールの分割アイコンをクリックすると、リクエスト/レスポンスのペインを左右と上下で切り替えられます。',
        'リクエストとレスポンスの間の区切りをドラッグして調整します（ダブルクリックでリセット）。',
        '左レールのサイドバー折りたたみアイコンをクリックすると、エディタ領域を広げられます。',
        `${mod}+Shift+L でいつでもダーク / ライトテーマを切り替えられます。`,
      ],
    },
  },
  shortcuts: {
    send: '現在のリクエストを送信 / 実行',
    save: '現在のリクエストの変更を保存',
    palette: 'コマンドパレットを開く（プロジェクトとリクエストを検索）',
    duplicate: '選択したリクエストまたはフォルダを複製',
    rename: '選択したリクエストまたはフォルダの名前を変更',
    delete: '選択したリクエストまたはフォルダを削除',
    theme: 'ダーク / ライトテーマを切り替え',
    escape: '開いているモーダル、ドロップダウン、名前変更を閉じる',
  },
});
