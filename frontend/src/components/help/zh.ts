import { HelpLocaleFactory } from './types';

export const zh: HelpLocaleFactory = (mod) => ({
  ui: {
    title: 'Koda API 文档与帮助',
    subtitle: 'Koda API 接口测试指南、快捷键与技巧',
    searchPlaceholder: '搜索帮助主题...',
    escToClose: '按 ESC 关闭',
    fullscreen: '全屏',
    exitFullscreen: '退出全屏',
    close: '关闭帮助 (Esc)',
    clearSearch: '清除帮助搜索',
    results: (n) => `共 ${n} 条结果，关键词`,
    noResults: '没有匹配的帮助主题',
    noResultsHint: '请尝试其他关键词，例如 REST、GraphQL、environment、cURL 或快捷键。',
  },
  tabs: {
    quickstart: '快速开始',
    protocols: '协议与请求',
    environments: '环境与变量',
    scripting: 'Pre-test 与 Tests',
    mock: 'Mock 服务器',
    importexport: '导入与导出',
    shortcuts: '键盘快捷键',
    faq: '常见问题与技巧',
  },
  topics: {
    'qs-overview': {
      title: 'Koda API 入门',
      summary: 'Koda API 是一体化的 API 开发、Mock 与测试工具，用于组织、测试和自动化 REST、GraphQL、gRPC 和 WebSocket API。',
      bullets: [
        '在 Projects Overview 中创建或选择一个项目，即可打开 API 请求工作区。',
        '使用顶部栏的图标打开项目动态、导入与导出以及 Cookies。请求历史、保存和代码片段按钮位于请求名称旁边。',
        `随时按 ${mod}+P 打开命令面板，快速跳转到任意请求或项目。`,
      ],
    },
    'qs-guest': {
      title: '访客模式与登录账号',
      summary: '无需账号即可在访客模式下立即使用 Koda API。所有集合、请求、环境和历史记录都保存在本地 SQLite 中。',
      bullets: [
        '访客模式可完全离线使用，支持 REST、GraphQL、gRPC、WebSocket、环境、Cookies 以及导入/导出。',
        '登录账号后可使用云同步、团队工作区、项目聊天和成员邀请。',
      ],
    },
    'qs-organize': {
      title: '整理文件夹与请求',
      summary: '使用嵌套文件夹、拖放排序和多选操作，让 API 集合保持整洁。',
      bullets: [
        '点击侧边栏的 + 按钮或右键点击文件夹，即可创建 REST、GraphQL、gRPC 或 WebSocket 请求。',
        '拖放请求或文件夹即可调整顺序或移动到其他文件夹。',
        `按住 ${mod}（或 Shift）多选项目，然后右键批量移动或批量删除。`,
        `未保存的修改会在标签页上显示黄色圆点。按 ${mod}+S 保存。`,
      ],
    },
    'proto-rest': {
      title: 'REST / HTTP 请求',
      summary: '发送 GET、POST、PUT、PATCH、DELETE、HEAD 和 OPTIONS 请求，完全控制查询参数、请求头、认证和请求体。',
      bullets: [
        'Params：交互式添加 URL 查询参数，并与地址栏保持同步。',
        'Authorization：支持 Bearer Token、Basic Auth、API Key 以及 OAuth/自定义请求头。',
        'Body：支持 JSON（带语法高亮与格式化）、Form Data、URL-Encoded、XML 和纯文本。',
        'Pre-test 与 Tests：编写在请求发送前运行的 JavaScript，以及在收到响应后运行的断言。',
      ],
    },
    'proto-graphql': {
      title: 'GraphQL 请求',
      summary: '编写 GraphQL 查询和变更，并配合 JSON 变量使用。',
      bullets: [
        '通过 + 菜单或新标签页的协议选择器创建 GraphQL 请求。',
        '输入 GraphQL 端点 URL，在 Query 编辑器中编写查询，并在 Variables JSON 面板中传入变量。',
      ],
    },
    'proto-grpc': {
      title: 'gRPC 请求',
      summary: '使用 JSON 负载和 metadata 请求头调用一元 gRPC 服务。',
      bullets: [
        '配置 gRPC 服务器地址/端口（例如 localhost:50051），并选择或加载 .proto 服务与方法。',
        '发送 JSON 请求消息，查看结构化的 gRPC 响应和状态码。',
      ],
    },
    'proto-ws': {
      title: 'WebSocket 连接',
      summary: '连接 ws:// 或 wss:// 端点并实时收发消息。',
      bullets: ['点击 Connect 打开 WebSocket 会话。', '发送文本或 JSON 消息，并实时查看收发消息日志。'],
    },
    'env-vars': {
      title: '使用环境与 {{变量}}',
      summary: '为 local、staging 或 production 等环境定义可复用的变量（如 base_url、token、api_key）。',
      bullets: [
        '在请求侧边栏顶部的下拉框中选择当前环境。',
        '点击下拉框旁的调节图标，创建、编辑或删除环境及其键值变量。',
        '使用双花括号引用变量：{{base_url}}/users。',
        '将鼠标悬停在地址栏中的 {{变量}} 上，可预览其在当前环境中的值。',
      ],
    },
    'env-cookies': {
      title: 'Cookie 管理',
      summary: '查看、添加、编辑或清除为 API 请求保存的各域名 Cookie。',
      bullets: [
        '点击顶部栏的 Cookie 图标打开 Cookies 管理。',
        '响应头 Set-Cookie 中的 Cookie 会自动保存，并在后续匹配的请求中发送。',
      ],
    },
    'script-pretest': {
      title: 'Pre-test 脚本（请求之前）',
      summary: 'Pre-test 在请求发送之前运行 JavaScript，可用于准备请求头、URL、请求体和变量。',
      bullets: [
        'ka.request.url、ka.request.method、ka.request.body（读取当前值）',
        'ka.request.setHeader(key, value) 以及 ka.request.headers.add / upsert / remove / get',
        'ka.request.setUrl(url) 和 ka.request.setBody(字符串或对象)',
        'ka.environment.get / set / has / unset / clear / toObject（ka.variables 用法相同）',
        'ka.sendRequest(...) 可先调用其他接口，例如获取 token（参见“调用其他接口”）。',
        'console.log / warn / error 的输出会显示在脚本日志中。',
        '支持 setTimeout / setInterval / clearTimeout / clearInterval。脚本会等待未完成的定时器；从未清除的 interval 会在 30 秒限制时停止。',
      ],
    },
    'script-tests': {
      title: 'Tests 脚本（响应之后）',
      summary: 'Tests 在收到响应之后运行 JavaScript，用于检查响应并保存后续请求需要的值。',
      bullets: [
        'ka.test("名称", function () { ... }) 注册一项检查，结果显示在响应的 Tests 面板中。',
        'ka.response.code / status / statusText / responseTime / responseSize / headers',
        'ka.response.json() 和 ka.response.text()',
        'ka.response.to.have.status(200) / header(名称, 值?) / body(文本?) / jsonBody(键?)',
        'ka.environment.set("token", 值) 会把值保存到当前环境，供后续请求使用。',
        '这里同样可以使用 ka.sendRequest(...)。',
      ],
    },
    'script-expect': {
      title: '使用 ka.expect 断言',
      summary: 'ka.expect(值) 在 ka.test 中检查一个值。加上 .not 可反转任意检查。',
      bullets: [
        '相等：.to.equal(x)、.to.eql(x)（深度相等）',
        '数字：.to.be.above(n) / below(n) / at.least(n) / at.most(n)',
        '类型：.to.be.a("string") / an("array")，.to.be.true / false / null / undefined / empty',
        '内容：.to.include(x)、.to.match(/regex/)、.to.have.property(名称, 值?)、.to.have.lengthOf(n)',
        '响应快捷方式：ka.expect(ka.response).to.have.status(200) / header(名称, 值?)',
        '暂不支持：deep/nested 属性路径、oneOf、keys、to.be.ok、JSON Schema 校验。',
      ],
    },
    'script-sendrequest': {
      title: '调用其他接口（ka.sendRequest）',
      summary: 'ka.sendRequest 可在 Pre-test 或 Tests 脚本中发送另一个 HTTP 请求，使用与普通请求相同的原生 HTTP 客户端。',
      bullets: [
        '传入 URL 字符串发送 GET 请求，或传入对象：{ url, method, header, body }。',
        'header 可以是对象 { "Key": "value" } 或列表 [{ key, value }]。',
        'body 可以是字符串、{ mode: "raw", raw: "..." } 或 { mode: "urlencoded", urlencoded: [{ key, value }] }。',
        'URL、请求头和请求体中的 {{变量}} 会使用当前环境的值替换。',
        '使用 await 获取响应，或像 Postman 一样传入回调函数 (err, res)。',
        '响应包含 code、status、statusText、headers、responseTime、responseSize、json() 和 text()。',
        '限制：每个脚本最多调用 20 次 sendRequest，每个脚本（含其请求）最长 30 秒。',
        '脚本在隔离的沙箱（QuickJS）中运行，无法访问应用、文件、localStorage、fetch 或 DOM。限制：每个脚本最长 30 秒，内存 32 MB。',
      ],
    },
    'script-utils': {
      title: '加密工具与 Postman 兼容性',
      summary: '用于签名和 ID 的内置工具，以及 Postman 脚本的处理方式。',
      bullets: [
        'ka.crypto.uuid()、ka.crypto.sha256(文本)、ka.crypto.hmacSha256(消息, 密钥)、ka.crypto.md5(文本)',
        'ka.crypto.base64Encode(文本) / base64Decode(文本)',
        'CryptoJS.SHA256 / HmacSHA256 / MD5（调用 .toString()），CryptoJS.enc.Base64.stringify / parse',
        '脚本只使用 ka. 前缀。导入时 Postman 脚本（pm.）会转换为 ka.，导出到 Postman 时再转换回 pm.。',
        '暂不可用：require() / 外部库、globals 与集合变量、setNextRequest、ka.response.cookies。',
      ],
    },
    'mock-setup': {
      title: '为每个请求设置 Mock 响应',
      summary: '每个请求可以有多个 Mock 响应，例如 200、400 和 500。Mock 服务器只响应至少配置了一个响应的请求。',
      bullets: [
        '在侧边栏中右键点击 REST 或 GraphQL 请求，选择“设置 Mock 响应”。',
        '从预设（200、201、400、401、404、500 等）添加响应，并设置状态码、响应头、响应体以及可选的延迟。',
        '列表顺序即优先级。使用箭头上移或下移响应；返回第一个已启用的响应。',
        '禁用响应可保留但不返回。Mock 随请求一起保存，并像其他请求数据一样同步。',
      ],
    },
    'mock-server': {
      title: '运行本地 Mock 服务器',
      summary: '点击顶部栏的 dns 图标打开 Mock 服务器，选择端口后点击 Start Server。',
      bullets: [
        '列表显示所有配置了 Mock 响应的请求。点击某一行即可直接编辑其 Mock。',
        '匹配路径时会忽略 {{base_url}} 等 {{变量}}、查询字符串和主机。:id 段可匹配任意值。',
        '发送 X-Koda-Mock-Status: 400 或 X-Koda-Mock-Name: <名称> 可获取指定响应，而不是最高优先级的响应。',
        '服务器运行时修改立即生效。未配置 Mock 的请求返回 404。',
      ],
    },
    'ie-import': {
      title: '导入 Postman 集合与 cURL',
      summary: '几秒钟内即可将现有集合或命令迁移到 Koda API。',
      bullets: [
        '点击顶部栏的“导入与导出”图标。',
        '导入 Postman Collection（v2.1 JSON），带入文件夹、请求、请求头、请求体和脚本。',
        '将 cURL 命令粘贴到 Import cURL 中，自动转换为 Koda API 请求。',
      ],
    },
    'ie-export': {
      title: '导出与代码生成',
      summary: '分享集合，或从任意请求生成可直接运行的客户端代码片段。',
      bullets: [
        '在“导入与导出”面板中使用 Export Collection 导出项目集合。',
        '在请求中点击请求名称旁的代码图标，即可复制 cURL、Go、JavaScript（Fetch/Axios）、Python 等代码片段。',
      ],
    },
    'faq-shortcuts': {
      title: '常用键盘快捷键',
      summary: '使用内置快捷键加快日常 API 测试流程。',
    },
    'faq-local-api': {
      title: '测试 localhost 与私有 API',
      summary: 'Koda API 直接在原生桌面运行时中执行请求，因此没有浏览器的 CORS 限制。',
      bullets: [
        '可以直接调用 http://localhost:8080、内网 IP 或自托管服务，不会出现 CORS 错误。',
        '如果请求无法连接，请确认目标服务器正在运行，并检查当前环境的 {{base_url}}。',
      ],
    },
    'faq-layout': {
      title: '自定义工作区布局与主题',
      summary: '根据屏幕调整面板、侧边栏宽度和颜色主题。',
      bullets: [
        '点击左侧栏的分屏图标，在左右并排和上下排列的请求/响应面板之间切换。',
        '拖动请求与响应面板之间的分隔条（双击可重置）。',
        '点击左侧栏的折叠侧边栏图标，扩大编辑区域。',
        `随时按 ${mod}+Shift+L 切换深色 / 浅色主题。`,
      ],
    },
  },
  shortcuts: {
    send: '发送 / 执行当前请求',
    save: '保存当前请求的修改',
    palette: '打开命令面板（搜索项目和请求）',
    duplicate: '复制所选请求或文件夹',
    rename: '重命名所选请求或文件夹',
    delete: '删除所选请求或文件夹',
    theme: '切换深色 / 浅色主题',
    escape: '关闭当前弹窗、下拉菜单或行内重命名',
  },
});
