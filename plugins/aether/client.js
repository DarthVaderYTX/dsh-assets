// ---- client/src/00-header.js ----
window.__ModuleLoader__.load({
  id: 'aether',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } = React;

    const NS = 'aether';
    const API = '/aether-api';
    const TAB_KEY = 'aether:active-tab-v2';
    const SIDEBAR_WIDTH_KEY = 'aether:sidebar-width';
    const PALETTE_HEIGHT_KEY = 'aether:palette-height';
    const LANGUAGE_KEY = 'aether:language';

    // 术语：UI 的「实验」= 内部 graph（DAG 定义）；UI 的「运行」= 内部 experiment（一次提交）。

// ---- client/src/10-locales.js ----
    // ---------------------------------------------------------- 文案

    const ZH = {
      panel: 'Aether',
      subtitle: '有向无环图任务执行管理器',
      'tab.runs': '实例',
      'tab.experiments': '实验',
      'tab.modules': '资源',
      workspace: '工作区',
      'workspace.title': '工作区',
      'workspace.change': '更改',
      'workspace.current': '当前目录',
      'workspace.pathLabel': '工作区目录',
      'workspace.pathHint': '所有模块、数据集、子图、实验与实例都会保存在此目录。目标目录为空时会复制当前数据；已有 state.json 时会直接切换到该工作区。',
      'workspace.apply': '切换工作区',
      'workspace.busy': '切换中…',
      'workspace.copied': '工作区已切换，并迁移了当前数据',
      'workspace.switched': '工作区已切换',
      'workspace.ioTitle': '导入 / 导出',
      'workspace.export': '导出工作区',
      'workspace.import': '导入工作区',
      'workspace.ioHint': '默认导出分类模块目录、实验/子图目录与模块文件；暂不包含实例记录。导入会替换当前资源与图，并先自动备份到工作区 .aether-backups。',
      'workspace.imported': '工作区已导入：{modules} 个模块、{graphs} 个实验',
      'confirm.importWorkspace.title': '导入工作区？',
      'confirm.importWorkspace.body': '导入会替换当前工作区的模块、数据集、子图、实验与模块文件；实例记录不会导入。当前数据会先备份。',
      'language.title': '插件语言',
      'language.auto': '自动',
      'language.zh': '中文',
      'language.en': 'English',
      'action.refresh': '刷新',
      'action.openFolder': '打开目录',
      'action.save': '保存',
      'action.cancel': '取消',
      'action.delete': '删除',
      'action.edit': '编辑',
      'action.create': '新建',
      'action.add': '添加',
      'action.remove': '移除',
      'action.close': '关闭',
      'action.back': '返回',
      'action.confirm': '确定',
      'common.loading': '正在加载…',
      'common.empty': '暂无内容',
      'common.name': '名称',
      'common.description': '描述',
      'common.status': '状态',
      'common.params': '参数',
      'common.updatedAt': '更新于',
      'common.duration': '耗时',
      'common.seconds': '秒',
      'common.nodes': '节点',
      'common.edges': '连线',
      'common.module': '模块',
      'common.graph': '图',
      'common.dash': '—',
      'status.pending': '等待',
      'status.running': '运行中',
      'status.succeeded': '成功',
      'status.failed': '失败',
      'status.skipped': '跳过',
      'status.cancelled': '已取消',
      'runStatus.succeeded': '完成',
      'runStatus.running': '执行中',
      'runStatus.failed': '失败',
      'runStatus.pending': '未开始',
      'runs.noNodes': '这个实例没有节点',
      'runs.outputMenu': '输出端口',
      'runs.viewOutput': '查看输出结果',
      'runs.downloadOutput': '下载输出内容',
      'runs.outputTitle': '输出结果',
      'runs.outputEmpty': '没有输出内容',
      'runs.outputUp': '返回上级',
      'runs.outputBinary': '该文件是二进制内容，无法预览；请下载查看。',
      'runs.outputTruncated': '内容过大，仅显示前 1MB。',
      'runs.outputHint': '点击或右键查看 / 下载输出',
      'environment.local': '本机',
      'environment.localHint': '在 dsh 宿主进程所在的机器上执行。',
      'executor.local': '本机执行器',
      'executor.remote': '远程执行器',
      'experiments.executor': '执行器',
      'experiments.environments': '执行环境',
      'graphs.planEnv': '环境',
      'experiments.title': '实例',
      'experiments.searchPlaceholder': '搜索实例 / 实验 / 模块 / 状态 / id',
      'experiments.emptyResult': '没有匹配的实例',
      'experiments.subtitle': '每个实例是实验 DAG 的一次提交；这里查看进度、日志与产物。',
      'experiments.new': '新建实例',
      'experiments.empty': '还没有实例。打开实验，在编辑器工具栏里点「提交实验」。',
      'experiments.select': '选择左侧的实例查看详情',
      'experiments.filter.all': '全部',
      'experiments.filter.running': '运行中',
      'experiments.filter.finished': '已结束',
      'experiments.filter.failed': '失败',
      'experiments.progress': '{done}/{total}',
      'experiments.nodeTable': '节点执行情况',
      'experiments.node': '节点',
      'experiments.exitCode': '退出码',
      'experiments.log': '日志',
      'experiments.logs': '执行日志',
      'experiments.stdout': '标准输出',
      'experiments.stderr': '错误输出',
      'experiments.logEmpty': '这个节点还没有输出。',
      'experiments.cancel': '取消实例',
      'experiments.rerun': '重跑',
      'experiments.copy': '复制',
      'experiments.copyOpened': '已复制为实验草稿，保存后创建新实验',
      'experiments.delete': '删除实例',
      'experiments.openDir': '打开实例目录',
      'experiments.name': '实例名称',
      'experiments.namePlaceholder': '留空则自动生成',
      'experiments.concurrency': '并发上限',
      'experiments.graph': '选择实验',
      'experiments.submit': '提交实验',
      'experiments.submitDraftTitle': '提交当前编辑',
      'experiments.draftSubmitHint': '本次实例按当前编辑内容运行；不点保存不会改变实验定义。',
      'experiments.noNodesToSubmit': '实验里还没有节点，无法提交。',
      'experiments.submitting': '正在提交…',
      'experiments.noGraphs': '还没有可运行的实验，先去「实验」里创建一个。',
      'experiments.noRunnableGraphs': '没有可单独运行的实验；子图需要在引用它的实验里运行。',
      'experiments.plan': '执行计划',
      'experiments.planSummary': '{nodes} 个节点 · {layers} 层',
      'experiments.startedAt': '开始',
      'experiments.endedAt': '结束',
      'experiments.paramsHint': '提交实例时使用的模块与参数已快照，之后修改实验不会影响这个实例。',
      'experiments.cancelHint': '取消会终止正在运行的节点，未开始的节点标记为已取消。',
      'experiments.deleteHint': '删除会移除这个实例的目录和日志，不可恢复。',
      'experiments.rerunHint': '按当前实验重新运行一次（会使用最新的模块与参数）。',
      'experiments.params': '参数',
      'experiments.subgraphNode': '子图',
      'graphs.title': '实验',
      'graphs.subtitle': '实验是一张有向无环图：添加模块使用、连接输入输出端口，保存后可以运行。',
      'graphs.empty': '还没有实验。新建一个，添加模块并用端口连线。',
      'graphs.new': '新建实验',
      'graphs.demo': '示例实验',
      'graphs.demoCreating': '生成中…',
      'graphs.open': '打开实验',
      'graphs.copyId': '复制实验 id',
      'graphs.deleteExperiment': '删除实验',
      'graphs.name': '实验名称',
      'graphs.desc': '说明',
      'graphs.addNode': '添加模块',
      'graphs.chooseModule': '选择模块',
      'graphs.noModules': '模块库还是空的，先去「模块」里创建一个。',
      'graphs.canvasEmpty': '从上方选一个模块并添加到画布。',
      'graphs.inspector': '模块设置',
      'graphs.selectNode': '在画布上点一个模块来编辑。',
      'graphs.nodeLabel': '显示名称',
      'graphs.nodeLabelPlaceholder': '默认使用模块名称',
      'graphs.nodeModule': '使用模块',
      'graphs.nodeRole': '节点类型',
      'graphs.nodeRoleDefault': '默认（按模块类型）',
      'graphs.nodeRoleHint': '仅影响画布颜色与标签，不改变执行逻辑。',
      'nodeRole.input': '输入',
      'nodeRole.process': '处理',
      'nodeRole.validate': '校验',
      'nodeRole.transform': '转换',
      'nodeRole.aggregate': '聚合',
      'nodeRole.output': '输出',
      'nodeRole.notify': '通知',
      'nodeRole.subgraph': '子图',
      'graphs.nodeDeps': '连线',
      'graphs.addDep': '添加连线',
      'graphs.depPlaceholder': '选择上游模块',
      'graphs.noDeps': '还没有连线。',
      'graphs.deleteNode': '删除模块',
      'graphs.edges': '连线',
      'graphs.save': '保存实验',
      'graphs.saveAs': '另存为新实验',
      'graphs.saveMenu': '保存选项',
      'graphs.saving': '正在保存…',
      'graphs.cycle': '存在环，请调整连线',
      'graphs.cycleBlocked': '这条连线会形成环，已取消',
      'graphs.typeMismatch': '无法连接：节点「{from}」的输出「{fromPort}」是{fromType}，节点「{to}」的输入「{toPort}」需要{toType}',
      'graphs.planNodes': '{n} 个可执行节点',
      'graphs.unsaved': '有未保存的修改',
      'graphs.subgraph': '子图',
      'graphs.openSubgraph': '在新标签页打开子图',
      'graphs.subgraphRunHint': '子图不能单独运行；保存会更新引用它的实验。',
      'confirm.closeTab.title': '关闭标签页？',
      'confirm.closeTab.body': '「{name}」还有未保存的修改，关闭后会丢失。',
      'graphs.subgraphTip': '这个模块会把实验「{name}」内联进来执行；模块参数会作为内层节点的默认值。',
      'graphs.fixErrors': '请先修正实验上的问题',
      'graphs.deleteHint': '删除后这个实验不会再出现在实例列表里；历史实例仍然保留。',
      'graphs.usedBy': '被子图模块引用',
      'graphs.nodesTitle': '模块与连线',
      'graphs.removeEdge': '删除连线',
      'canvas.tidy': '整理',
      'canvas.reset': '复位',
      'canvas.resetHint': '复位布局并统一节点大小',
      'canvas.zoomIn': '放大',
      'canvas.zoomOut': '缩小',
      'canvas.zoomReset': '恢复 100%',
      'canvas.hint': '拖拽空白处平移 · 滚轮缩放 · Shift+左键框选模块与连线 · 从端口拖出连线 · 从右侧拖入模块',
      'canvas.subgraphPortHint': '右键端口可暴露为子图输入/输出',
      'canvas.mergeSubgraph': '合并为子图',
      'canvas.flattenSubgraph': '展平子图',
      'canvas.input': '输入',
      'canvas.output': '输出',
      'canvas.inputs': '输入',
      'canvas.outputs': '输出',
      'canvas.none': '无',
      'canvas.noPorts': '无端口',
      'canvas.connectHint': '从模块右侧的输出端点拖到另一模块左侧的输入端点；反向拖也可以。',
      'canvas.edgeSelected': '已选中的连线',
      'canvas.deleteSelected': '删除选中',
      'canvas.runHint': '拖拽空白处平移 · 滚轮缩放 · 拖拽节点调整位置 · 点击节点查看日志',
      'canvas.paletteTitle': '添加模块',
      'canvas.searchPlaceholder': '搜索模块、子图、数据集',
      'canvas.filter.all': '全部',
      'canvas.filter.command': '模块',
      'canvas.filter.graph': '子图',
      'canvas.filter.dataset': '数据集',
      'canvas.emptyPalette': '没有匹配的项',
      'canvas.paletteHint': '拖拽到画布，或双击 / 按 Enter 添加',
      'canvas.nodeParamsHint': '继承模块默认参数，可在这里覆盖。',
      'canvas.dropHint': '放到画布上',
      'canvas.resizeSidebar': '拖动调整画布宽度',
      'canvas.resizePalette': '拖动调整添加模块区高度',
      'canvas.resizeNode': '拖动调整节点大小',
      'canvas.portSummary': '{inputs} 入 · {outputs} 出',
      'canvas.direction': '布局',
      'canvas.vertical': '上下',
      'canvas.horizontal': '左右',
      'modules.title': '资源',
      'modules.subtitle': '资源包括命令模块、子图模块与数据集；新建时可选模块或数据集，创建后不可修改。',
      'modules.empty': '还没有资源。创建一个模块或数据集开始。',
      'modules.new': '新建资源',
      'modules.edit': '详情',
      'modules.id': 'ID',
      'modules.copyId': '复制 id',
      'modules.delete': '删除资源',
      'modules.kind': '资源类型',
      'modules.kind.command': '模块',
      'modules.kind.graph': '子图',
      'modules.kind.dataset': '数据集',
      'modules.datasetUri': '数据集 URI / 路径',
      'modules.datasetUriHint': '本地路径或 URL；数据集节点执行时会把该值写给下游。',
      'modules.datasetFormat': '格式',
      'modules.datasetFormatHint': '例如 jsonl / csv / parquet（可选）',
      'modules.datasetPortsHint': '数据集只有输出端点，用于连接到下游模块的输入。',
      'modules.ports': '端口',
      'modules.inputs': '输入端口',
      'modules.outputs': '输出端口',
      'modules.addPort': '添加端口',
      'modules.portPlaceholder': '端口名',
      'modules.requiredInput': '必填',
      'modules.requiredInputHint': '勾选表示该输入端口必须连线；未勾选为可选。',
      'modules.requiredCount': '必填 {n}',
      'modules.paramsDefaultHint': '这里填写的是参数默认值；实验中的节点可以单独覆盖，画布节点会显示合并后的参数。',
      'modules.portsHint': '端口是画布上的连线端点；每个端口都有类型；模块可以没有输入或输出，用空列表表示。',
      'modules.typeLabel': '类型',
      'modules.type.string': '文本',
      'modules.type.number': '数字',
      'modules.type.boolean': '布尔',
      'modules.type.json': 'JSON',
      'modules.type.file': '文件',
      'modules.type.directory': '目录',
      'modules.command': '命令模板',
      'modules.commandHint': '可选。留空时尝试执行提交文件/目录的入口；填写时通过 shell 执行。使用 @@输入/输出/参数名@@ 引用已定义名称，保存前会校验占位符。',
      'modules.templateRefs': '可用引用',
      'modules.templateNoRefs': '还没有可引用的输入、输出或参数',
      'modules.timeout': '超时（秒）',
      'modules.params': '默认参数',
      'modules.paramsHint': '节点会继承这里的默认值，可在节点上覆盖。',
      'modules.graphRef': '引用的实验',
      'modules.graphRefHint': '该实验会在使用此模块的节点处内联执行。',
      'modules.environment': '执行环境',
      'modules.environmentHint': '决定模块由哪个执行器运行。当前只有本机执行器；接入远程执行器后，由调度器按环境选择执行位置。',
      'modules.usedBy': '被使用',
      'modules.usedByCount': '{n} 张图',
      'modules.notUsed': '尚未被使用',
      'modules.envTitle': '执行时注入的环境',
      'modules.assetTitle': '模块文件 / 目录',
      'modules.assetKind.file': '文件',
      'modules.assetKind.directory': '目录',
      'modules.chooseFile': '选择文件',
      'modules.chooseDir': '选择目录',
      'modules.clearAsset': '移除',
      'modules.assetRequired': '新建命令模块必须提交一个文件或目录',
      'modules.assetOptional': '可提交一个文件或目录作为模块实现',
      'modules.assetHint': '提交的文件会复制到 Aether 工作区；命令留空时尝试执行该文件或目录中的 run.sh / main.py / index.js 等入口。',
      'modules.assetFiles': '共 {n} 个文件',
      'modules.assetUploading': '提交中…',
      'modules.assetTooLarge': '文件总大小超过 12MB，请精简后重试',
      'modules.assetUploadFailed': '文件提交失败',
      'modules.noAsset': '未提交文件',
      'modules.envHint': 'AETHER_INPUT_FILE（上游输入 JSON 文件）、AETHER_NODE_DIR（节点目录）、AETHER_PARAMS（参数 JSON）、AETHER_INPUTS（上游摘要 JSON）、AETHER_RUN_ID / AETHER_NODE_PATH。',
      'modules.noGraphs': '还没有实验可选，先创建一个实验。',
      'modules.deleteHint': '删除后模块会从模块库移除；被图引用的模块不能直接删除。',
      'modules.version': '版本',
      'modules.versionLabel': 'v{version}',
      'modules.readonlyHint': '资源创建后不可修改；如需调整，请删除后重新创建。',
      'modules.versionHint': '资源创建后不可修改，版本固定为 v{version}。',
      'modules.versionHistory': '历史版本：{n} 个',
      'modules.searchPlaceholder': '搜索模块、子图、数据集',
      'modules.emptyResult': '没有匹配的模块',
      'newModule.title': '新建资源',
      'newModule.subtitle': '选择资源类型并填写基础配置，创建后进入完整编辑器。',
      'newModule.type': '资源类型',
      'newModule.typeModule': '模块',
      'newModule.typeDataset': '数据集',
      'newModule.commandDesc': '一段通过 shell 执行的命令，可配置输入 / 输出与参数。',
      'newModule.graphDesc': '引用另一个实验，作为子图内联执行。',
      'newModule.datasetDesc': '数据集 URI / 路径，只有输出端口。',
      'newModule.choose': '创建',
      'newModule.name': '名称',
      'newModule.namePlaceholder': '例如：数据清洗',
      'newModule.description': '描述',
      'newModule.descriptionPlaceholder': '可选，说明资源的用途',
      'newModule.asset': '模块文件 / 文件夹',
      'newModule.assetHint': '必须选择提交内容；文件或文件夹会复制到资源自己的 files/ 目录。',
      'newModule.chooseFile': '选择文件',
      'newModule.chooseDirectory': '选择文件夹',
      'newModule.command': '执行命令模板（可选）',
      'newModule.commandPlaceholder': '使用 @@参数名@@ 引用参数，例如 node run.js --lr @@lr@@',
      'newModule.commandHint': '可先留空；如需引用输入/输出/参数，请先在创建后的编辑器中定义，再填写命令模板。',
      'newModule.datasetUri': '数据集 URI / 路径',
      'newModule.datasetUriPlaceholder': '例如 datasets/data.jsonl 或 https://…',
      'newModule.datasetFormat': '格式',
      'newModule.datasetFormatPlaceholder': '例如 jsonl / csv / parquet',
      'newModule.datasetSource': '数据来源',
      'newModule.datasetEdit': '直接编辑',
      'newModule.datasetImport': '从文件导入',
      'newModule.datasetText': '数据集内容',
      'newModule.datasetTextPlaceholder': 'JSONL 每行一个 JSON；CSV 直接粘贴文本',
      'newModule.datasetFile': '导入文件',
      'newModule.chooseDatasetFile': '选择文件',
      'newModule.datasetFileHint': '仅支持 .jsonl / .csv 文件，选择后自动识别格式。',
      'newModule.datasetFormatHint': '目前支持 JSONL 和 CSV。',
      'newModule.datasetOutputHint': '默认一个输出，名称默认 output，可修改并选择类型',
      'newModule.validationOutputName': '请填写数据集输出名称',
      'newModule.validationDatasetContent': '请填写数据集内容',
      'newModule.validationDatasetFile': '请选择要导入的数据文件',
      'newModule.invalidJsonl': '第 {line} 行不是合法 JSON',
      'newModule.datasetFileType': '仅支持 .jsonl 和 .csv 文件',
      'newModule.datasetHint': '创建后默认输出端口为 rows，可在编辑器中继续添加。',
      'newModule.create': '创建资源',
      'newModule.creating': '创建中…',
      'newModule.stepHint': '创建后会打开资源编辑器，可继续配置端口、参数、执行环境与版本。',
      'newModule.validationName': '请填写资源名称',
      'newModule.validationAsset': '请选择模块文件或文件夹',
      'newModule.validationDatasetUri': '请填写数据集 URI / 路径',
      'newModule.configName': '名称',
      'newModule.configEmpty': '还没有配置，点击 + 添加',
      'newModule.validationConfigName': '请填写输入 / 输出 / 参数的名称',
      'newModule.validationDuplicateName': '名称「{name}」重复',
      'modules.placeholder.name': '例如：训练模型',
      'modules.placeholder.description': '这个模块做什么、输入输出是什么',
      'modules.placeholder.command': 'node scripts/run.js --input "@@input@@" --output "@@output@@"',
      'modules.save': '保存',
      'modules.saving': '正在保存…',
      'modules.commandTitle': '命令模块',
      'modules.graphTitle': '子图模块',
      'modules.usage': '引用它的图',
      'common.addParam': '添加参数',
      'common.paramKey': '参数名',
      'common.paramValue': '值',
      'common.noParams': '没有参数',
      'toast.saved': '已保存',
      'toast.demoCreated': '已生成示例实验',
      'toast.savedAs': '已另存为新实验「{name}」',
      'toast.mergedSubgraph': '已合并为子图，保存实验后生效',
      'toast.flattenedSubgraph': '已展平子图，保存实验后生效',
      'toast.exposedPort': '已暴露为子图端口，保存子图后生效',
      'toast.unexposedPort': '已取消暴露，保存子图后生效',
      'toast.deleted': '已删除',
      'toast.submitted': '实验已提交',
      'toast.cancelled': '已请求取消',
      'toast.rerun': '已重新提交',
      'toast.failed': '操作失败：{message}',
      'toast.opened': '已打开目录',
      'toast.copied': '已复制',
      'error.load': '无法加载 Aether 状态：{message}',
      'error.title': '无法加载 Aether',
      'error.retry': '重试',
      'confirm.deleteModule.title': '删除模块？',
      'confirm.deleteModule.body': '模块「{name}」将从模块库移除。',
      'confirm.deleteGraph.title': '删除实验？',
      'confirm.deleteGraph.body': '实验「{name}」将从实验列表移除。',
      'confirm.deleteRun.title': '删除实例？',
      'confirm.deleteRun.body': '实例「{name}」的目录与日志会被删除。',
      'confirm.cancelRun.title': '取消实例？',
      'confirm.cancelRun.body': '正在运行的节点会被终止，未开始的节点标记为已取消。',
      'log.title': '节点日志',
      'log.refresh': '刷新',
      'log.close': '关闭',
      'log.copy': '复制全部',
      'graphEditor.new': '新建实验',
      'graphEditor.edit': '编辑实验',
      'graphEditor.copy': '副本',
      'graphEditor.copyHint': '这是复制的实验草稿；保存后会创建一个新实验，不会修改原实验。',
      'graphEditor.unsavedSubmitHint': '有未保存的修改：提交只按当前编辑运行一次，不会写回实验。',
      'graphs.copySuffix': '副本',
      'graphs.editSubgraph': '编辑子图',
      'graphs.cyclicReference': '不能添加「{name}」：会形成子图循环引用（{path}）。',
      'graphs.exposeInput': '暴露为子图输入',
      'graphs.exposeOutput': '暴露为子图输出',
      'graphs.unexposePort': '取消暴露',
      'graphs.mergedSubgraphSuffix': '子图',
      'graphs.mergedSubgraphDesc': '由选中节点合并生成的子图。',
      'graphs.mergedModuleDesc': '由选中节点合并生成的子图模块。',
      'graphs.flattenEmpty': '子图里没有节点，无法展平。',
      'graphs.mergedPortConflict': '选中节点的外部输入/输出端口重名（{port}），无法合并为子图。',
      'moduleEditor.new': '新建模块',
      'moduleEditor.edit': '资源详情',
    };

    const EN = {
      panel: 'Aether',
      subtitle: 'Directed-acyclic-graph task execution manager',
      'tab.runs': 'Instances',
      'tab.experiments': 'Experiments',
      'tab.modules': 'Resources',
      workspace: 'Workspace',
      'workspace.title': 'Workspace',
      'workspace.change': 'Change',
      'workspace.current': 'Current directory',
      'workspace.pathLabel': 'Workspace directory',
      'workspace.pathHint': 'Modules, datasets, subgraphs, experiments and instances are stored here. An empty target is copied from the current workspace; a target with state.json is opened as-is.',
      'workspace.apply': 'Switch workspace',
      'workspace.busy': 'Switching…',
      'workspace.copied': 'Workspace switched; current data was migrated',
      'workspace.switched': 'Workspace switched',
      'workspace.ioTitle': 'Import / export',
      'workspace.export': 'Export workspace',
      'workspace.import': 'Import workspace',
      'workspace.ioHint': 'Exports categorized modules, experiment/subgraph folders and module files; instances are not included for now. Import replaces resources and graphs, backing up the current workspace under .aether-backups first.',
      'workspace.imported': 'Workspace imported: {modules} modules, {graphs} experiments',
      'confirm.importWorkspace.title': 'Import workspace?',
      'confirm.importWorkspace.body': 'Importing replaces the current modules, datasets, subgraphs, experiments and module files; instances are not imported. Current data is backed up first.',
      'language.title': 'Plugin language',
      'language.auto': 'Auto',
      'language.zh': '中文',
      'language.en': 'English',
      'action.refresh': 'Refresh',
      'action.openFolder': 'Open folder',
      'action.save': 'Save',
      'action.cancel': 'Cancel',
      'action.delete': 'Delete',
      'action.edit': 'Edit',
      'action.create': 'New',
      'action.add': 'Add',
      'action.remove': 'Remove',
      'action.close': 'Close',
      'action.back': 'Back',
      'action.confirm': 'Confirm',
      'common.loading': 'Loading…',
      'common.empty': 'Nothing here yet',
      'common.name': 'Name',
      'common.description': 'Description',
      'common.status': 'Status',
      'common.params': 'Parameters',
      'common.updatedAt': 'Updated',
      'common.duration': 'Duration',
      'common.seconds': 'seconds',
      'common.nodes': 'nodes',
      'common.edges': 'edges',
      'common.module': 'Module',
      'common.graph': 'Graph',
      'common.dash': '—',
      'status.pending': 'Pending',
      'status.running': 'Running',
      'status.succeeded': 'Succeeded',
      'status.failed': 'Failed',
      'status.skipped': 'Skipped',
      'status.cancelled': 'Cancelled',
      'runStatus.succeeded': 'Completed',
      'runStatus.running': 'Running',
      'runStatus.failed': 'Failed',
      'runStatus.pending': 'Not started',
      'runs.noNodes': 'This instance has no nodes',
      'runs.outputMenu': 'Output port',
      'runs.viewOutput': 'View output',
      'runs.downloadOutput': 'Download output',
      'runs.outputTitle': 'Output',
      'runs.outputEmpty': 'No output',
      'runs.outputUp': 'Up',
      'runs.outputBinary': 'This is a binary file; download it to view.',
      'runs.outputTruncated': 'Content is large; only the first 1MB is shown.',
      'runs.outputHint': 'Click or right-click to view or download output',
      'environment.local': 'Local',
      'environment.localHint': 'Run on the machine hosting the dsh process.',
      'executor.local': 'Local executor',
      'executor.remote': 'Remote executor',
      'experiments.executor': 'Executor',
      'experiments.environments': 'Environments',
      'graphs.planEnv': 'Environment',
      'experiments.title': 'Instances',
      'experiments.searchPlaceholder': 'Search instance / experiment / module / status / id',
      'experiments.emptyResult': 'No instances match',
      'experiments.subtitle': 'Each instance is one submission of an experiment DAG; inspect progress, logs and artifacts here.',
      'experiments.new': 'New instance',
      'experiments.empty': 'No instances yet. Open an experiment and submit it from the editor toolbar.',
      'experiments.select': 'Select an instance on the left to see details',
      'experiments.filter.all': 'All',
      'experiments.filter.running': 'Running',
      'experiments.filter.finished': 'Finished',
      'experiments.filter.failed': 'Failed',
      'experiments.progress': '{done}/{total}',
      'experiments.nodeTable': 'Node execution',
      'experiments.node': 'Node',
      'experiments.exitCode': 'Exit code',
      'experiments.log': 'Log',
      'experiments.logs': 'Execution log',
      'experiments.stdout': 'stdout',
      'experiments.stderr': 'stderr',
      'experiments.logEmpty': 'This node has no output yet.',
      'experiments.cancel': 'Cancel instance',
      'experiments.rerun': 'Run again',
      'experiments.copy': 'Copy',
      'experiments.copyOpened': 'Copied to an experiment draft; saving creates a new experiment',
      'experiments.delete': 'Delete instance',
      'experiments.openDir': 'Open instance folder',
      'experiments.name': 'Instance name',
      'experiments.namePlaceholder': 'Leave blank to generate one',
      'experiments.concurrency': 'Concurrency limit',
      'experiments.graph': 'Experiment',
      'experiments.submit': 'Submit',
      'experiments.submitDraftTitle': 'Submit current edit',
      'experiments.draftSubmitHint': 'This instance runs the current edit; the experiment changes only when you save it.',
      'experiments.noNodesToSubmit': 'The experiment has no nodes to submit.',
      'experiments.submitting': 'Submitting…',
      'experiments.noGraphs': 'No experiments to run yet. Create one under Experiments first.',
      'experiments.noRunnableGraphs': 'No standalone experiment to run; subgraphs run through their parent experiment.',
      'experiments.plan': 'Execution plan',
      'experiments.planSummary': '{nodes} nodes · {layers} layers',
      'experiments.startedAt': 'Started',
      'experiments.endedAt': 'Ended',
      'experiments.paramsHint': 'Modules and parameters are snapshotted when the instance is submitted; later experiment edits do not affect it.',
      'experiments.cancelHint': 'Cancelling stops running nodes and marks pending nodes as cancelled.',
      'experiments.deleteHint': 'Deleting removes this instance folder and its logs permanently.',
      'experiments.rerunHint': 'Run the current experiment again with the latest modules and parameters.',
      'experiments.params': 'Parameters',
      'experiments.subgraphNode': 'Subgraph',
      'graphs.title': 'Experiments',
      'graphs.subtitle': 'An experiment is a DAG: add module usages, connect input and output ports, save, then run it.',
      'graphs.empty': 'No experiments yet. Create one, add modules and connect their ports.',
      'graphs.new': 'New experiment',
      'graphs.demo': 'Demo experiment',
      'graphs.demoCreating': 'Creating…',
      'graphs.open': 'Open experiment',
      'graphs.copyId': 'Copy experiment id',
      'graphs.deleteExperiment': 'Delete experiment',
      'graphs.name': 'Experiment name',
      'graphs.desc': 'Description',
      'graphs.addNode': 'Add module',
      'graphs.chooseModule': 'Choose a module',
      'graphs.noModules': 'The module library is empty. Create a module first.',
      'graphs.canvasEmpty': 'Pick a module above and add it to the canvas.',
      'graphs.inspector': 'Module settings',
      'graphs.selectNode': 'Select a module on the canvas to edit it.',
      'graphs.nodeLabel': 'Display name',
      'graphs.nodeLabelPlaceholder': 'Defaults to the module name',
      'graphs.nodeModule': 'Module usage',
      'graphs.nodeRole': 'Node type',
      'graphs.nodeRoleDefault': 'Default (by module kind)',
      'graphs.nodeRoleHint': 'Only changes canvas color and label; execution semantics are unchanged.',
      'nodeRole.input': 'Input',
      'nodeRole.process': 'Process',
      'nodeRole.validate': 'Validate',
      'nodeRole.transform': 'Transform',
      'nodeRole.aggregate': 'Aggregate',
      'nodeRole.output': 'Output',
      'nodeRole.notify': 'Notify',
      'nodeRole.subgraph': 'Subgraph',
      'graphs.nodeDeps': 'Connections',
      'graphs.addDep': 'Add connection',
      'graphs.depPlaceholder': 'Choose an upstream module',
      'graphs.noDeps': 'No connections yet.',
      'graphs.deleteNode': 'Delete module',
      'graphs.edges': 'Edges',
      'graphs.save': 'Save experiment',
      'graphs.saveAs': 'Save as new experiment',
      'graphs.saveMenu': 'Save options',
      'graphs.saving': 'Saving…',
      'graphs.cycle': 'The experiment contains a cycle',
      'graphs.cycleBlocked': 'That connection would create a cycle and was cancelled',
      'graphs.typeMismatch': 'Cannot connect: output "{fromPort}" on "{from}" is {fromType}, but input "{toPort}" on "{to}" requires {toType}',
      'graphs.planNodes': '{n} executable nodes',
      'graphs.unsaved': 'Unsaved changes',
      'graphs.subgraph': 'Subgraph',
      'graphs.openSubgraph': 'Open subgraph in a new tab',
      'graphs.subgraphRunHint': 'Subgraphs cannot run on their own; saving updates the experiments that reference them.',
      'confirm.closeTab.title': 'Close this tab?',
      'confirm.closeTab.body': '“{name}” has unsaved changes that will be lost.',
      'graphs.subgraphTip': 'This module inlines experiment “{name}” when run; module parameters become defaults for the inner nodes.',
      'graphs.fixErrors': 'Fix the experiment problems first',
      'graphs.deleteHint': 'Deleting removes the experiment from the run list; past runs keep their records.',
      'graphs.usedBy': 'Referenced by subgraph module',
      'graphs.nodesTitle': 'Modules and edges',
      'graphs.removeEdge': 'Remove edge',
      'canvas.tidy': 'Tidy',
      'canvas.reset': 'Reset',
      'canvas.resetHint': 'Reset layout and unify node sizes',
      'canvas.zoomIn': 'Zoom in',
      'canvas.zoomOut': 'Zoom out',
      'canvas.zoomReset': 'Reset to 100%',
      'canvas.hint': 'Drag the background to pan · wheel to zoom · Shift+left-drag to select modules and edges · drag from a port to connect · drag modules in from the right',
      'canvas.subgraphPortHint': 'Right-click a port to expose it as a subgraph input/output',
      'canvas.mergeSubgraph': 'Merge into subgraph',
      'canvas.flattenSubgraph': 'Flatten subgraph',
      'canvas.input': 'Input',
      'canvas.output': 'Output',
      'canvas.inputs': 'Inputs',
      'canvas.outputs': 'Outputs',
      'canvas.none': 'none',
      'canvas.noPorts': 'No ports',
      'canvas.connectHint': 'Drag from an output port on the right to an input port on the left; the reverse works too.',
      'canvas.edgeSelected': 'Selected edge',
      'canvas.deleteSelected': 'Delete selection',
      'canvas.runHint': 'Drag the background to pan · wheel to zoom · drag nodes to rearrange · click a node for logs',
      'canvas.paletteTitle': 'Add modules',
      'canvas.searchPlaceholder': 'Search modules, subgraphs, datasets',
      'canvas.filter.all': 'All',
      'canvas.filter.command': 'Modules',
      'canvas.filter.graph': 'Subgraphs',
      'canvas.filter.dataset': 'Datasets',
      'canvas.emptyPalette': 'Nothing matches',
      'canvas.paletteHint': 'Drag onto the canvas, or double-click / press Enter to add',
      'canvas.nodeParamsHint': 'Inherited from the module defaults; override them here.',
      'canvas.dropHint': 'Drop on the canvas',
      'canvas.resizeSidebar': 'Drag to resize the canvas',
      'canvas.resizePalette': 'Drag to resize the module palette',
      'canvas.resizeNode': 'Drag to resize the node',
      'canvas.portSummary': '{inputs} in · {outputs} out',
      'canvas.direction': 'Layout',
      'canvas.vertical': 'Vertical',
      'canvas.horizontal': 'Horizontal',
      'modules.title': 'Resources',
      'modules.subtitle': 'Resources include command modules, subgraph modules and datasets; new resources can be modules or datasets, and cannot be changed after creation.',
      'modules.empty': 'No resources yet. Create a module or dataset to start.',
      'modules.new': 'New resource',
      'modules.edit': 'Details',
      'modules.id': 'ID',
      'modules.copyId': 'Copy id',
      'modules.delete': 'Delete resource',
      'modules.kind': 'Resource type',
      'modules.kind.command': 'Module',
      'modules.kind.graph': 'Subgraph',
      'modules.kind.dataset': 'Dataset',
      'modules.datasetUri': 'Dataset URI / path',
      'modules.datasetUriHint': 'A local path or URL; a dataset node writes it to downstream nodes when run.',
      'modules.datasetFormat': 'Format',
      'modules.datasetFormatHint': 'e.g. jsonl / csv / parquet (optional)',
      'modules.datasetPortsHint': 'Datasets have output ports only; connect them to downstream inputs.',
      'modules.ports': 'Ports',
      'modules.inputs': 'Input ports',
      'modules.outputs': 'Output ports',
      'modules.addPort': 'Add port',
      'modules.portPlaceholder': 'Port name',
      'modules.requiredInput': 'Required',
      'modules.requiredInputHint': 'Checked inputs must be connected; unchecked inputs are optional.',
      'modules.requiredCount': '{n} required',
      'modules.paramsDefaultHint': 'These are default parameter values; nodes in experiments can override them, and canvas nodes show the merged values.',
      'modules.portsHint': 'Ports are the connection endpoints on the canvas; every port has a type; a module may have no inputs or no outputs.',
      'modules.typeLabel': 'Type',
      'modules.type.string': 'Text',
      'modules.type.number': 'Number',
      'modules.type.boolean': 'Boolean',
      'modules.type.json': 'JSON',
      'modules.type.file': 'File',
      'modules.type.directory': 'Directory',
      'modules.command': 'Command template',
      'modules.commandHint': 'Optional. Leave blank to run the submitted file/directory entrypoint; otherwise it runs through the shell. Reference defined names as @@input/output/param@@; placeholders are validated before save.',
      'modules.templateRefs': 'Available references',
      'modules.templateNoRefs': 'No inputs, outputs or parameters defined yet',
      'modules.timeout': 'Timeout (seconds)',
      'modules.params': 'Default parameters',
      'modules.paramsHint': 'Nodes inherit these defaults and can override them.',
      'modules.graphRef': 'Experiment',
      'modules.graphRefHint': 'This experiment is inlined where the module is used.',
      'modules.environment': 'Execution environment',
      'modules.environmentHint': 'Chooses which executor runs the module. Only the local executor exists today; a remote executor will let a scheduler pick a location per environment.',
      'modules.usedBy': 'Used by',
      'modules.usedByCount': '{n} experiments',
      'modules.notUsed': 'Not used yet',
      'modules.envTitle': 'Injected environment',
      'modules.assetTitle': 'Module file / directory',
      'modules.assetKind.file': 'File',
      'modules.assetKind.directory': 'Directory',
      'modules.chooseFile': 'Choose file',
      'modules.chooseDir': 'Choose directory',
      'modules.clearAsset': 'Remove',
      'modules.assetRequired': 'A new command module must include a file or directory',
      'modules.assetOptional': 'Optionally include a file or directory as the module implementation',
      'modules.assetHint': 'Files are copied into the Aether workspace. If the command is blank, Aether tries run.sh / main.py / index.js and similar entrypoints.',
      'modules.assetFiles': '{n} files',
      'modules.assetUploading': 'Submitting…',
      'modules.assetTooLarge': 'Files exceed 12MB in total; trim them and retry',
      'modules.assetUploadFailed': 'Failed to submit files',
      'modules.noAsset': 'No file',
      'modules.envHint': 'AETHER_INPUT_FILE (upstream inputs JSON), AETHER_NODE_DIR (node folder), AETHER_PARAMS (params JSON), AETHER_INPUTS (upstream summary JSON), AETHER_RUN_ID / AETHER_NODE_PATH.',
      'modules.noGraphs': 'No experiments available; create one first.',
      'modules.deleteHint': 'Deleting removes the module from the library; modules used by graphs cannot be deleted.',
      'modules.version': 'Version',
      'modules.versionLabel': 'v{version}',
      'modules.readonlyHint': 'Resources cannot be changed after creation. Delete and recreate to adjust.',
      'modules.versionHint': 'Resources cannot be changed after creation; the version stays at v{version}.',
      'modules.versionHistory': 'History: {n} versions',
      'modules.searchPlaceholder': 'Search modules, subgraphs, datasets',
      'modules.emptyResult': 'No modules match',
      'newModule.title': 'New resource',
      'newModule.subtitle': 'Choose a resource type and fill in the basics; the full editor opens after creation.',
      'newModule.type': 'Resource type',
      'newModule.typeModule': 'Module',
      'newModule.typeDataset': 'Dataset',
      'newModule.commandDesc': 'A shell command with configurable ports and parameters.',
      'newModule.graphDesc': 'Reference another experiment and inline it as a subgraph.',
      'newModule.datasetDesc': 'A dataset URI / path with output ports only.',
      'newModule.choose': 'Create',
      'newModule.name': 'Name',
      'newModule.namePlaceholder': 'e.g. Data cleaning',
      'newModule.description': 'Description',
      'newModule.descriptionPlaceholder': 'Optional purpose of this resource',
      'newModule.asset': 'Module file / folder',
      'newModule.assetHint': 'Required. The selected file or folder is copied into this resource\'s own files/ directory.',
      'newModule.chooseFile': 'Choose file',
      'newModule.chooseDirectory': 'Choose folder',
      'newModule.command': 'Command template (optional)',
      'newModule.commandPlaceholder': 'Reference params as @@name@@, e.g. node run.js --lr @@lr@@',
      'newModule.commandHint': 'Can be left empty; to reference inputs/outputs/params, define them in the editor after creation, then fill the template.',
      'newModule.datasetUri': 'Dataset URI / path',
      'newModule.datasetUriPlaceholder': 'e.g. datasets/data.jsonl or https://…',
      'newModule.datasetFormat': 'Format',
      'newModule.datasetFormatPlaceholder': 'e.g. jsonl / csv / parquet',
      'newModule.datasetSource': 'Data source',
      'newModule.datasetEdit': 'Edit directly',
      'newModule.datasetImport': 'Import from file',
      'newModule.datasetText': 'Dataset content',
      'newModule.datasetTextPlaceholder': 'JSONL: one JSON per line; CSV: paste text',
      'newModule.datasetFile': 'Import file',
      'newModule.chooseDatasetFile': 'Choose file',
      'newModule.datasetFileHint': 'Only .jsonl / .csv files; format is detected from the extension.',
      'newModule.datasetFormatHint': 'JSONL and CSV are supported for now.',
      'newModule.datasetOutputHint': 'One output by default, named output; rename it and choose its type',
      'newModule.validationOutputName': 'Enter a dataset output name',
      'newModule.validationDatasetContent': 'Enter dataset content',
      'newModule.validationDatasetFile': 'Choose a dataset file to import',
      'newModule.invalidJsonl': 'Line {line} is not valid JSON',
      'newModule.datasetFileType': 'Only .jsonl and .csv files are supported',
      'newModule.datasetHint': 'Created with a default rows output port; add more in the editor.',
      'newModule.create': 'Create resource',
      'newModule.creating': 'Creating…',
      'newModule.stepHint': 'The resource editor opens after creation for ports, parameters, environment and versions.',
      'newModule.validationName': 'Enter a resource name',
      'newModule.validationAsset': 'Choose a module file or folder',
      'newModule.validationDatasetUri': 'Enter a dataset URI / path',
      'newModule.configName': 'Name',
      'newModule.configEmpty': 'Nothing configured yet; click + to add',
      'newModule.validationConfigName': 'Enter a name for each input / output / parameter',
      'newModule.validationDuplicateName': 'Duplicate name "{name}"',
      'modules.placeholder.name': 'e.g. Train model',
      'modules.placeholder.description': 'What this module does and what it consumes or produces',
      'modules.placeholder.command': 'node scripts/run.js --input "@@input@@" --output "@@output@@"',
      'modules.save': 'Save',
      'modules.saving': 'Saving…',
      'modules.commandTitle': 'Command module',
      'modules.graphTitle': 'Subgraph module',
      'modules.usage': 'Referenced by',
      'common.addParam': 'Add parameter',
      'common.paramKey': 'Parameter',
      'common.paramValue': 'Value',
      'common.noParams': 'No parameters',
      'toast.saved': 'Saved',
      'toast.demoCreated': 'Demo experiment created',
      'toast.savedAs': 'Saved as a new experiment: {name}',
      'toast.mergedSubgraph': 'Merged into a subgraph; save the experiment to apply',
      'toast.flattenedSubgraph': 'Subgraph flattened; save the experiment to apply',
      'toast.exposedPort': 'Port exposed; save the subgraph to apply',
      'toast.unexposedPort': 'Exposure removed; save the subgraph to apply',
      'toast.deleted': 'Deleted',
      'toast.submitted': 'Experiment submitted',
      'toast.cancelled': 'Cancellation requested',
      'toast.rerun': 'Submitted again',
      'toast.failed': 'Action failed: {message}',
      'toast.opened': 'Folder opened',
      'toast.copied': 'Copied',
      'error.load': 'Could not load Aether state: {message}',
      'error.title': 'Could not load Aether',
      'error.retry': 'Retry',
      'confirm.deleteModule.title': 'Delete module?',
      'confirm.deleteModule.body': 'Module “{name}” will be removed from the library.',
      'confirm.deleteGraph.title': 'Delete experiment?',
      'confirm.deleteGraph.body': 'Experiment “{name}” will be removed from the experiment list.',
      'confirm.deleteRun.title': 'Delete instance?',
      'confirm.deleteRun.body': 'The folder and logs of instance “{name}” will be deleted.',
      'confirm.cancelRun.title': 'Cancel instance?',
      'confirm.cancelRun.body': 'Running nodes are stopped and pending nodes are marked cancelled.',
      'log.title': 'Node log',
      'log.refresh': 'Refresh',
      'log.close': 'Close',
      'log.copy': 'Copy all',
      'graphEditor.new': 'New experiment',
      'graphEditor.edit': 'Edit experiment',
      'graphEditor.copy': 'Copy',
      'graphEditor.copyHint': 'This is a copied experiment draft; saving creates a new experiment and leaves the original untouched.',
      'graphEditor.unsavedSubmitHint': 'Unsaved changes: submitting runs this edit once without saving it to the experiment.',
      'graphs.copySuffix': 'copy',
      'graphs.editSubgraph': 'Edit subgraph',
      'graphs.cyclicReference': 'Cannot add "{name}": it would create a subgraph reference cycle ({path}).',
      'graphs.exposeInput': 'Expose as subgraph input',
      'graphs.exposeOutput': 'Expose as subgraph output',
      'graphs.unexposePort': 'Remove exposure',
      'graphs.mergedSubgraphSuffix': 'subgraph',
      'graphs.mergedSubgraphDesc': 'Subgraph created by merging the selected nodes.',
      'graphs.mergedModuleDesc': 'Subgraph module created by merging the selected nodes.',
      'graphs.flattenEmpty': 'The subgraph has no nodes to flatten.',
      'graphs.mergedPortConflict': 'The selected nodes expose the same boundary port as both input and output ({port}); cannot merge into one subgraph.',
      'moduleEditor.new': 'New module',
      'moduleEditor.edit': 'Resource details',
    };

// ---- client/src/20-styles.js ----
    // ---------------------------------------------------------- 样式

    const STYLE = `
.ath-root {
  --ath-accent: #1456f0;
  --ath-accent-strong: #0e3fbf;
  --ath-accent-soft: #e8eefe;
  --ath-green: #35bd4b;
  --ath-yellow: #ffc60a;
  --ath-red: #f54a45;
  --ath-gray: #8f959e;
  --ath-green-40: rgba(53, 189, 75, 0.4);
  --ath-yellow-40: rgba(255, 198, 10, 0.4);
  --ath-red-40: rgba(245, 74, 69, 0.4);
  --ath-gray-40: rgba(143, 149, 158, 0.4);
  --ath-green-ink: #32a645;
  --ath-yellow-ink: #8a5d00;
  --ath-red-ink: #f54a45;
  --ath-gray-ink: #646a73;
  --ath-dataset-ink: #1456f0;
  --ath-dataset: #336df4;
  --ath-dataset-40: rgba(51, 109, 244, 0.4);
  --ath-edge: #bbbfc4;
  --ath-border-soft: #dee0e3;
  --ath-shadow-soft: 0 2px 8px rgba(31, 35, 41, .06);
  /* 飞书中性色 / 表面色，覆盖插件内部的 DSH 主题别名 */
  --dsw-alias-bg-base: #f5f6f7;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #eff0f1;
  --dsw-alias-bg-overlay: #ffffff;
  --dsw-alias-label-primary: #1f2329;
  --dsw-alias-label-secondary: #646a73;
  --dsw-alias-label-tertiary: #8f959e;
  --dsw-alias-border-l1: #d0d3d6;
  --dsw-alias-border-l2: #dee0e3;
  height: 100%;
  min-height: 520px;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.5;
  overflow: hidden;
}
.ath-root *, .ath-root *::before, .ath-root *::after { box-sizing: border-box; }
.ath-root button, .ath-root input, .ath-root textarea, .ath-root select { font: inherit; }
.ath-topbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.ath-brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
.ath-brand-mark {
  width: 28px; height: 28px; border-radius: 9px; flex: 0 0 auto;
  display: grid; place-items: center;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.ath-logo-svg { display: block; border-radius: 9px; }
.ath-brand-copy { display: flex; flex-direction: column; min-width: 0; }
.ath-brand-title { font-size: 15px; font-weight: 650; letter-spacing: .01em; }
.ath-brand-sub { font-size: 11.5px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ath-top-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; flex: 0 0 auto; flex-wrap: wrap; justify-content: flex-end; }
.ath-workspace {
  display: inline-flex; align-items: center; gap: 6px; max-width: 320px;
  padding: 4px 9px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
}
.ath-workspace span { min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.ath-workspace-edit {
  flex: 0 0 auto; border: 0; background: transparent; padding: 0;
  color: var(--ath-accent); font-size: 10px; cursor: pointer;
}
.ath-workspace-edit:hover { text-decoration: underline; }
.ath-lang-select {
  border: 1px solid var(--ath-border-soft); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  padding: 4px 7px; font-size: 11.5px; cursor: pointer;
}
.ath-tabs {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 2px;
  padding: 0 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.ath-tab {
  appearance: none; border: 0; background: transparent; cursor: pointer;
  padding: 10px 12px 9px;
  color: var(--dsw-alias-label-secondary);
  border-bottom: 2px solid transparent;
  font-size: 13px;
}
.ath-tab:hover { color: var(--dsw-alias-label-primary); }
.ath-tab[data-active="true"] { color: var(--dsw-alias-label-primary); border-bottom-color: var(--ath-accent); font-weight: 600; }
.ath-tab-count { margin-left: 6px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.ath-editor-tabs {
  flex: 0 0 auto; display: flex; align-items: flex-end; gap: 4px;
  padding: 6px 16px 0; overflow-x: auto; border-bottom: 1px solid var(--ath-border-soft);
}
.ath-editor-tab {
  display: flex; align-items: center; min-width: 0; max-width: 260px;
  border: 1px solid transparent; border-bottom: 0; border-radius: 8px 8px 0 0;
  background: transparent;
}
.ath-editor-tab[data-active="true"] {
  background: var(--dsw-alias-bg-layer-1);
  border-color: var(--ath-border-soft);
}
.ath-editor-tab-label {
  appearance: none; border: 0; background: transparent; cursor: pointer;
  display: inline-flex; align-items: center; gap: 5px; min-width: 0;
  padding: 6px 4px 6px 10px; font-size: 11.5px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ath-editor-tab[data-active="true"] .ath-editor-tab-label { color: var(--dsw-alias-label-primary); font-weight: 600; }
.ath-editor-tab-badge {
  flex: 0 0 auto; font-size: 9.5px; padding: 1px 4px; border-radius: 4px;
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary);
}
.ath-editor-tab-close {
  flex: 0 0 auto; width: 20px; height: 20px; margin-right: 4px;
  border: 0; border-radius: 4px; background: transparent; cursor: pointer;
  color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1;
}
.ath-editor-tab-close:hover { background: color-mix(in srgb, var(--ath-red) 12%, transparent); color: var(--ath-red); }
.ath-subgraph-link { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
.ath-asset-chip {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
  padding: 6px 8px; border: 1px solid var(--ath-border-soft);
  border-radius: 8px; background: var(--dsw-alias-bg-layer-1);
}
.ath-body { flex: 1 1 auto; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
.ath-page {
  flex: 1 1 auto; min-height: 0; width: 100%; max-width: none; margin: 0;
  padding: 16px 20px 20px; overflow: auto; display: flex; flex-direction: column;
}
.ath-page-runs { overflow: hidden; }
.ath-page-runs .ath-split { flex: 1 1 auto; min-height: 0; align-items: stretch; }
.ath-page-runs .ath-split > div { min-height: 0; overflow: auto; }
.ath-page-runs .ath-split > div:first-child { display: flex; flex-direction: column; overflow: hidden; }
.ath-page-runs .ath-run-list { min-height: 0; overflow: auto; flex: 1 1 auto; }
.ath-page-editor { overflow: hidden; }
.ath-page-editor .ath-editor {
  flex: 1 1 auto; min-height: 0;
  grid-template-columns: minmax(0, 1fr) 10px min(var(--ath-sidebar-width, 340px), 55%);
  gap: 10px 4px;
}
.ath-editor-resizer {
  align-self: stretch; position: relative; z-index: 2;
  cursor: col-resize; touch-action: none;
}
.ath-editor-resizer::before {
  content: ''; position: absolute; top: 6px; bottom: 6px; left: 4px; width: 2px;
  border-radius: 2px; background: var(--ath-border-soft);
}
.ath-editor-resizer:hover::before, .ath-editor-resizer:active::before { background: var(--ath-accent); }
.ath-page-head { display: flex; align-items: flex-start; gap: 14px; margin-bottom: 12px; flex: 0 0 auto; }
.ath-page-title { margin: 0; font-size: 17px; font-weight: 650; }
.ath-page-sub { margin: 3px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); max-width: 720px; }
.ath-page-head .ath-actions { margin-left: auto; }
.ath-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ath-save-group { display: inline-flex; align-items: stretch; }
.ath-save-group .ath-btn:first-child { border-top-right-radius: 0; border-bottom-right-radius: 0; }
.ath-save-group .ath-save-more {
  border-top-left-radius: 0; border-bottom-left-radius: 0;
  padding-left: 8px; padding-right: 8px; min-width: 28px; justify-content: center;
  border-left: 1px solid color-mix(in srgb, #fff 28%, transparent);
}
.ath-btn {
  display: inline-flex; align-items: center; gap: 6px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  border-radius: 8px; padding: 6px 11px; cursor: pointer;
  font-size: 12.5px; line-height: 1.4;
}
.ath-btn:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.ath-btn:disabled { opacity: .55; cursor: not-allowed; }
.ath-btn-primary { background: var(--ath-accent); border-color: transparent; color: #fff; }
.ath-btn-primary:hover { background: var(--ath-accent-strong); filter: none; }
.ath-btn-danger { color: var(--ath-red); }
.ath-btn-ghost { border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); }
.ath-btn-ghost:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.ath-icon-btn {
  border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-secondary);
  border-radius: 7px; width: 26px; height: 26px; cursor: pointer; line-height: 1;
  display: inline-grid; place-items: center; font-size: 16px;
}
.ath-icon-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l1); }
.ath-badge {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 1px 7px; border-radius: 999px; font-size: 10.5px; line-height: 1.7;
  border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-2); white-space: nowrap;
}
.ath-badge[data-kind="command"] { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
.ath-badge[data-kind="graph"] { color: var(--dsw-alias-label-secondary); border-color: var(--dsw-alias-border-l1); }
.ath-badge[data-kind="dataset"] { color: var(--ath-dataset); border-color: color-mix(in srgb, var(--ath-dataset) 32%, transparent); }
.ath-status {
  display: inline-flex; align-items: center; gap: 5px; font-size: 11px; white-space: nowrap;
  padding: 1px 7px; border-radius: 999px; border: 1px solid transparent; font-weight: 500;
}
.ath-status::before {
  content: ""; width: 6px; height: 6px; border-radius: 50%;
  background: var(--ath-status-dot, currentColor);
}
.ath-status[data-status="running"] {
  --ath-status-dot: var(--ath-yellow);
  color: var(--ath-yellow-ink);
  background: color-mix(in srgb, var(--ath-yellow) 14%, #fff);
  border-color: color-mix(in srgb, var(--ath-yellow) 30%, #dee0e3);
}
.ath-status[data-status="succeeded"] {
  --ath-status-dot: var(--ath-green);
  color: var(--ath-green-ink);
  background: color-mix(in srgb, var(--ath-green) 12%, #fff);
  border-color: color-mix(in srgb, var(--ath-green) 24%, #dee0e3);
}
.ath-status[data-status="failed"] {
  --ath-status-dot: var(--ath-red);
  color: var(--ath-red-ink);
  background: color-mix(in srgb, var(--ath-red) 12%, #fff);
  border-color: color-mix(in srgb, var(--ath-red) 24%, #dee0e3);
}
.ath-status[data-status="pending"], .ath-status[data-status="skipped"],
.ath-status[data-status="cancelled"] {
  --ath-status-dot: var(--ath-gray);
  color: var(--ath-gray-ink);
  background: color-mix(in srgb, var(--ath-gray) 10%, #fff);
  border-color: color-mix(in srgb, var(--ath-gray) 22%, #dee0e3);
}
.ath-muted { color: var(--dsw-alias-label-secondary); }
.ath-error { color: var(--ath-red); font-size: 12px; }
.ath-card {
  border: 1px solid var(--ath-border-soft);
  border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1);
  padding: 13px 14px;
  box-shadow: var(--ath-shadow-soft);
}
.ath-card.ath-form { margin: 0; min-width: 0; }
.ath-form[disabled] button { display: none; }
.ath-form[disabled] input:not([type="checkbox"]):not([type="file"]),
.ath-form[disabled] textarea,
.ath-form[disabled] select {
  color: var(--dsw-alias-label-primary);
  -webkit-text-fill-color: var(--dsw-alias-label-primary);
  opacity: 1;
  background: var(--dsw-alias-bg-layer-2);
  cursor: default;
}
.ath-form[disabled] input[type="checkbox"] { cursor: default; }
.ath-field { display: flex; flex-direction: column; gap: 5px; }
.ath-field + .ath-field { margin-top: 12px; }
.ath-label { font-size: 11.5px; font-weight: 600; color: var(--dsw-alias-label-secondary); letter-spacing: .01em; }
.ath-hint { font-size: 11px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.ath-input, .ath-select, .ath-textarea {
  width: 100%; border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  border-radius: 8px; padding: 7px 9px; font-size: 12.5px;
}
.ath-input:focus, .ath-select:focus, .ath-textarea:focus {
  outline: 2px solid rgba(20, 86, 240, .22); outline-offset: -1px;
  border-color: var(--ath-accent);
}
.ath-textarea { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; line-height: 1.65; resize: vertical; min-height: 96px; }
.ath-mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.ath-row { display: flex; align-items: center; gap: 8px; }
.ath-row > * { min-width: 0; }
.ath-grid-2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.ath-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ath-chip {
  border: 1px solid var(--dsw-alias-border-l1); background: transparent;
  color: var(--dsw-alias-label-secondary); border-radius: 999px;
  padding: 3px 10px; font-size: 11.5px; cursor: pointer;
}
.ath-chip[data-active="true"] {
  color: var(--ath-accent-strong); border-color: color-mix(in srgb, var(--ath-accent) 35%, var(--dsw-alias-border-l1));
  background: var(--ath-accent-soft); font-weight: 600;
}
.ath-empty {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  min-height: 220px; padding: 28px; text-align: center;
  border: 1px dashed var(--dsw-alias-border-l1); border-radius: 12px;
  color: var(--dsw-alias-label-secondary); font-size: 12.5px;
}
.ath-empty strong { color: var(--dsw-alias-label-primary); font-size: 14px; font-weight: 600; }
.ath-spinner { width: 16px; height: 16px; border: 2px solid color-mix(in srgb, var(--ath-accent) 25%, transparent); border-top-color: var(--ath-accent); border-radius: 50%; animation: ath-spin .8s linear infinite; }
.ath-loading { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 64px 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.ath-load-error { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 56px 20px; text-align: center; }
.ath-load-error h2 { margin: 0; font-size: 15px; }
.ath-load-error p { margin: 0; max-width: 480px; color: var(--dsw-alias-label-secondary); font-size: 12px; overflow-wrap: anywhere; }
.ath-split { display: grid; grid-template-columns: minmax(260px, 330px) minmax(0, 1fr); gap: 14px; align-items: start; }
.ath-run-list { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.ath-run-item {
  display: flex; flex-direction: column; gap: 5px;
  padding: 10px 12px; border: 0; border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: transparent; text-align: left; cursor: pointer; color: inherit;
}
.ath-run-item:last-child { border-bottom: 0; }
.ath-run-item:hover { background: var(--dsw-alias-bg-layer-2); }
.ath-run-item[data-active="true"] { background: var(--ath-accent-soft); box-shadow: inset 2px 0 0 var(--ath-accent); }
.ath-run-title { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; min-width: 0; }
.ath-run-title > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-run-meta { display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ath-progress { height: 4px; border-radius: 999px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); }
.ath-progress > i { display: block; height: 100%; background: var(--ath-accent); transition: width .3s ease; }
.ath-progress[data-status="running"] > i { background: var(--ath-yellow); }
.ath-progress[data-status="succeeded"] > i { background: var(--ath-green); }
.ath-progress[data-status="failed"] > i { background: var(--ath-red); }
.ath-progress[data-status="pending"] > i,
.ath-progress[data-status="cancelled"] > i,
.ath-progress[data-status="skipped"] > i { background: var(--ath-gray); }
.ath-detail { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.ath-detail-head { display: flex; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
.ath-detail-title { margin: 0; font-size: 16px; font-weight: 650; overflow-wrap: anywhere; }
.ath-detail-meta { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 11px; color: var(--dsw-alias-label-secondary); margin-top: 3px; }
.ath-detail-actions { margin-left: auto; display: flex; gap: 7px; flex-wrap: wrap; }
.ath-stat-row { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.ath-stat-row b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.ath-node-table { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.ath-node-row { display: grid; grid-template-columns: minmax(140px, 1.6fr) minmax(110px, 1fr) 92px 78px 64px 62px; gap: 10px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 11.5px; }
.ath-node-row:last-child { border-bottom: 0; }
.ath-node-row[data-head="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 10.5px; font-weight: 600; }
.ath-node-name { display: flex; flex-direction: column; min-width: 0; }
.ath-node-name strong { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-node-name code { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
.ath-node-error { grid-column: 1 / -1; color: var(--ath-red); font-size: 10.5px; overflow-wrap: anywhere; }
.ath-node-info { position: absolute; display: flex; flex-direction: column; overflow: hidden; pointer-events: none; }
.ath-node-id { font-size: 8.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-node-kv { font-size: 8.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-node-resize-grip {
  position: absolute; right: 0; bottom: 0; z-index: 4;
  width: 24px; height: 24px;
  border-bottom-right-radius: 7px;
  background: linear-gradient(
    135deg,
    transparent 49%,
    color-mix(in srgb, var(--ath-node-rail) 11%, #fff) 49%
  );
  cursor: nwse-resize; touch-action: none;
}
.ath-node-resize-grip:hover {
  background: linear-gradient(
    135deg,
    transparent 49%,
    color-mix(in srgb, var(--ath-node-rail) 18%, #fff) 49%
  );
}
.ath-param-chip { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-radius: 4px; padding: 1px 5px; }
.ath-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.ath-module-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; padding: 10px 12px; }
.ath-module-toolbar .ath-input { max-width: 340px; }
.ath-version-bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
.ath-check { display: inline-flex; align-items: center; gap: 7px; font-size: 12px; color: var(--dsw-alias-label-primary); cursor: pointer; }
.ath-check input { accent-color: var(--ath-accent); }
.ath-chip-radio { display: inline-flex; align-items: center; gap: 5px; position: relative; }
.ath-chip-radio:focus-within { outline: 2px solid rgba(20, 86, 240, .22); outline-offset: 1px; }
.ath-radio-input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.ath-type-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ath-type-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left;
  padding: 12px; border: 1px solid var(--ath-border-soft); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1); color: inherit; cursor: pointer;
}
.ath-type-card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.ath-type-title { font-size: 13px; }
.ath-type-action { margin-top: 6px; font-size: 11px; color: var(--ath-accent); font-weight: 600; }
.ath-module-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-layer-1); padding: 13px 14px; }
.ath-module-card:hover { border-color: var(--dsw-alias-border-l2); }
.ath-module-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.ath-module-name { min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-module-version { margin-left: auto; flex: 0 0 auto; }
.ath-module-desc { font-size: 11.5px; color: var(--dsw-alias-label-secondary); min-height: 34px; overflow-wrap: anywhere; }
.ath-graph-card { width: 100%; text-align: left; color: inherit; cursor: pointer; appearance: none; }
.ath-graph-card:hover { background: var(--dsw-alias-bg-layer-2); }
.ath-graph-card:focus-visible { outline: 2px solid rgba(20, 86, 240, .32); outline-offset: 1px; }
.ath-graph-id, .ath-module-id { font-size: 10px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.ath-module-foot { display: flex; align-items: center; gap: 8px; margin-top: auto; padding-top: 3px; }
.ath-module-foot .ath-actions { margin-left: auto; }
.ath-editor { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 12px; align-items: stretch; }
.ath-editor-main, .ath-editor-side { display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; }
.ath-page-editor .ath-editor-side { overflow: hidden; }
.ath-editor-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; flex: 0 0 auto; }
.ath-editor-errors {
  flex: 0 0 auto; max-height: 120px; overflow: auto; margin-bottom: 10px;
  padding: 9px 12px; border: 1px solid var(--ath-red);
  border-radius: 9px; background: var(--dsw-alias-bg-layer-1);
}
.ath-editor-meta { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 10px; flex: 0 0 auto; }
.ath-editor-title { margin: 0; font-size: 16px; font-weight: 650; }
.ath-editor-head .ath-actions { margin-left: auto; }
.ath-canvas-wrap { border: 1px solid var(--dsw-alias-border-l1); border-radius: 11px; background: var(--dsw-alias-bg-base); overflow: auto; }
.ath-canvas { position: relative; }
.ath-canvas svg { position: absolute; inset: 0; overflow: visible; pointer-events: none; }
.ath-canvas-node {
  position: absolute; width: 168px; height: 68px;
  display: flex; flex-direction: column; justify-content: center; gap: 3px;
  padding: 8px 11px; text-align: left;
  border: 1px solid #94a3b8; border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1); color: inherit; cursor: pointer;
  box-shadow: 0 1px 2px rgba(15, 23, 42, .06);
}
.ath-canvas-node:hover { border-color: #64748b; }
.ath-canvas-node[data-kind="dataset"] {
  border-color: color-mix(in srgb, var(--ath-dataset) 55%, #64748b);
  background: color-mix(in srgb, var(--ath-dataset) 38%, var(--dsw-alias-bg-layer-1));
}
.ath-canvas-node[data-selected="true"] { border-color: #64748b; box-shadow: 0 0 0 2px rgba(100, 116, 139, .18); }
.ath-canvas-node-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-canvas-node-meta { display: flex; align-items: center; gap: 5px; font-size: 10px; color: var(--dsw-alias-label-secondary); overflow: hidden; white-space: nowrap; }
.ath-canvas-node-meta > span { overflow: hidden; text-overflow: ellipsis; }
.ath-node-tag { font-size: 9px; padding: 0 4px; border-radius: 3px; border: 1px solid currentColor; color: var(--ath-yellow-ink); flex: 0 0 auto; }
.ath-node-env { margin-left: 6px; font-size: 9.5px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px; padding: 0 4px; white-space: nowrap; }
.ath-port-edit-row { display: grid; grid-template-columns: minmax(0, 1fr) 78px 24px; gap: 6px; align-items: center; margin-bottom: 6px; }
.ath-port-edit-row-required { grid-template-columns: minmax(0, 1fr) 78px auto 24px; }
.ath-readonly-value { display: flex; align-items: center; min-height: 28px; }
.ath-type-select { width: auto; min-width: 72px; padding: 5px 6px; font-size: 11px; }
.ath-template-refs { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 6px; }
.ath-template-ref {
  padding: 1px 5px; border-radius: 4px; border: 1px solid var(--ath-border-soft);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px;
}
.ath-port-required {
  display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
  font-size: 10.5px; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.ath-port-required input { accent-color: var(--ath-accent); }
.ath-canvas-viewport {
  position: relative;
  flex: 1 1 auto;
  min-height: 240px;
  height: auto;
  overflow: hidden;
  border: 1px solid var(--ath-border-soft);
  border-radius: 12px;
  background-color: var(--dsw-alias-bg-base);
  background-image: radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--dsw-alias-border-l1) 70%, transparent) 1px, transparent 0);
  background-size: 22px 22px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.ath-canvas-viewport[data-panning="true"] { cursor: grabbing; }
.ath-canvas-viewport[data-connecting="true"] { cursor: crosshair; }
.ath-canvas-layer { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.ath-canvas-empty {
  position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center;
  padding: 24px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 12.5px; pointer-events: none;
}
.ath-node-card {
  position: absolute; width: 200px;
  border: 1px solid #94a3b8; border-radius: 11px;
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: 0 1px 2px rgba(32, 43, 61, .05);
  cursor: grab;
}
.ath-node-card:active { cursor: grabbing; }
.ath-node-card[data-kind="dataset"] {
  border-color: color-mix(in srgb, var(--ath-dataset) 55%, #64748b);
  background: color-mix(in srgb, var(--ath-dataset) 38%, var(--dsw-alias-bg-layer-1));
}
.ath-node-card[data-kind="dataset"] .ath-node-head { border-bottom-color: color-mix(in srgb, var(--ath-dataset) 45%, #64748b); }
.ath-node-card[data-kind="dataset"] .ath-node-tag { color: var(--ath-dataset); }
.ath-node-card[data-selected="true"] {
  border-color: #64748b;
  box-shadow: 0 0 0 2px rgba(100, 116, 139, .18);
}
.ath-node-head {
  height: 38px; padding: 2px 10px;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto;
  column-gap: 5px; align-content: center;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.ath-node-title { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-node-tag {
  grid-column: 2; grid-row: 1; align-self: center;
  font-size: 8.5px; line-height: 1.5; color: var(--ath-yellow-ink);
  border: 1px solid currentColor; border-radius: 3px; padding: 0 3px;
}
.ath-node-sub { grid-column: 1 / -1; grid-row: 2; font-size: 9.5px; line-height: 1.3; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-node-ports { padding: 0; }
.ath-port-row { height: 22px; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 10px; }
.ath-port-name { font-size: 9.5px; color: var(--dsw-alias-label-secondary); max-width: 78px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-port-out-name { text-align: right; margin-left: auto; }
.ath-node-noports { height: 22px; display: flex; align-items: center; padding: 0 10px; font-size: 9.5px; color: var(--dsw-alias-label-secondary); }
.ath-port-dot {
  position: absolute; z-index: 2; width: 12px; height: 12px; border-radius: 50%;
  background: var(--dsw-alias-bg-base); border: 2px solid var(--dsw-alias-label-secondary);
  cursor: crosshair;
}
.ath-port-in { left: -7px; }
.ath-port-out { right: -7px; border-color: #64748b; }
.ath-port-dot:hover { transform: scale(1.3); border-color: #64748b; }
.ath-port-dot[data-exposed="true"] {
  border-color: var(--ath-accent);
  background: color-mix(in srgb, var(--ath-accent) 22%, var(--dsw-alias-bg-base));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ath-accent) 16%, transparent);
}
.ath-port-dot.ath-port-required {
  border-color: #64748b; border-width: 3px;
  background: color-mix(in srgb, #64748b 18%, var(--dsw-alias-bg-base));
}
.ath-vport-name[data-required="true"], .ath-port-in-name[data-required="true"] {
  color: var(--ath-accent); font-weight: 650;
}
.ath-edges { pointer-events: none; overflow: visible; }
.ath-edge { fill: none; stroke: var(--ath-edge); stroke-width: 1.6; }
.ath-edge[data-selected="true"] { stroke: var(--ath-accent); stroke-width: 2.4; }
.ath-edge-hit { fill: none; stroke: transparent; stroke-width: 16; pointer-events: stroke; cursor: pointer; }
.ath-edge-pending { fill: none; stroke: var(--ath-accent); stroke-width: 1.8; stroke-dasharray: 4 4; opacity: .85; }
.ath-connect-origin { position: absolute; z-index: 3; width: 8px; height: 8px; border-radius: 50%; background: var(--ath-accent); opacity: .7; pointer-events: none; }
.ath-marquee {
  position: absolute; z-index: 5; pointer-events: none;
  border: 1px dashed var(--ath-accent);
  background: color-mix(in srgb, var(--ath-accent) 12%, transparent);
}
.ath-canvas-tools {
  position: absolute; top: 10px; right: 10px; z-index: 6;
  display: flex; align-items: center; gap: 4px; padding: 4px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px;
  background: var(--dsw-alias-bg-overlay); box-shadow: 0 4px 14px rgba(15, 23, 42, .12);
}
.ath-canvas-tools .ath-btn { padding: 4px 8px; font-size: 11.5px; }
.ath-zoom-value {
  border: 1px solid var(--dsw-alias-border-l1); background: transparent;
  color: var(--dsw-alias-label-secondary); border-radius: 6px;
  min-width: 44px; height: 24px; font-size: 10.5px; cursor: pointer;
}
.ath-tool-sep { width: 1px; height: 18px; background: var(--dsw-alias-border-l1); margin: 0 3px; }
.ath-canvas-hint {
  position: absolute; left: 12px; bottom: 10px; z-index: 4; max-width: 72%;
  padding: 4px 7px; border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 84%, transparent);
  color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 1.5;
  pointer-events: none;
}
.ath-node-card[data-direction="vertical"] .ath-node-head {
  position: absolute; top: 15px; left: 0; right: 0; height: 38px; border-bottom: 0;
}
.ath-node-vports {
  position: absolute; top: 0; bottom: 0; left: 8px; right: 8px;
  display: flex; flex-direction: column; justify-content: space-between;
  pointer-events: none;
}
.ath-node-vports-row { display: flex; justify-content: space-around; gap: 0; height: 14px; align-items: center; }
.ath-vport-name {
  max-width: 64px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 9px; color: var(--dsw-alias-label-secondary);
  /* 上层 .ath-node-vports 不接收鼠标，端口名要保持可悬停 / 可右键。 */
  pointer-events: auto;
}
.ath-vport-empty { font-size: 9px; color: var(--dsw-alias-label-secondary); opacity: .55; }
.ath-port-dot.ath-port-top, .ath-port-dot.ath-port-bottom { right: auto; }
.ath-segmented {
  display: flex; align-items: center; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 6px;
}
.ath-seg-btn {
  border: 0; background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 10.5px; padding: 4px 9px; cursor: pointer;
}
.ath-seg-btn[data-active="true"] {
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-weight: 600;
}
.ath-layout-toggle { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-border-l1); }
.ath-layout-toggle .ath-seg-btn { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); }
.ath-layout-toggle .ath-seg-btn[data-active="true"] {
  background: var(--ath-accent-soft); color: var(--ath-accent-strong);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ath-accent) 30%, transparent);
}
.ath-palette {
  display: flex; flex-direction: column; gap: 7px; flex: 0 0 auto;
  min-height: 0; max-height: calc(100% - 160px);
}
.ath-palette-head { display: flex; align-items: center; gap: 6px; }
.ath-palette-list {
  display: flex; flex-direction: column; gap: 2px;
  flex: 1 1 auto; min-height: 0; max-height: none;
  overflow: auto; padding-right: 2px;
}
.ath-palette-resizer {
  flex: 0 0 auto; position: relative; height: 10px; margin: -4px 0;
  cursor: row-resize; touch-action: none;
}
.ath-palette-resizer::before {
  content: ''; position: absolute; left: 0; right: 0; top: 4px; height: 2px;
  border-radius: 2px; background: var(--ath-border-soft);
}
.ath-palette-resizer:hover::before, .ath-palette-resizer:active::before { background: var(--ath-accent); }
.ath-palette-item {
  display: flex; flex-direction: column; gap: 2px; text-align: left;
  border: 1px solid transparent; border-radius: 8px;
  background: transparent; color: inherit; padding: 6px 8px; cursor: grab;
}
.ath-palette-item:active { cursor: grabbing; }
.ath-palette-item:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l1); }
.ath-palette-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ath-palette-name { font-size: 12px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-palette-meta { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.ath-palette-desc {
  font-size: 10px; color: var(--dsw-alias-label-secondary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ath-inspector { flex: 1 1 auto; min-height: 0; overflow: auto; }
.ath-module-detail {
  display: flex; flex-direction: column; gap: 6px; margin-bottom: 4px;
  padding: 8px 10px; border: 1px solid var(--ath-border-soft); border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2);
}
.ath-module-detail-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.ath-module-detail-name { font-size: 12px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-param-summary { display: flex; flex-wrap: wrap; gap: 4px; }
.ath-canvas-viewport[data-dragover="true"] {
  outline: 2px dashed var(--ath-accent);
  outline-offset: -4px;
  background-color: color-mix(in srgb, var(--ath-accent) 5%, var(--dsw-alias-bg-base));
}
.ath-canvas-warning {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 8;
  max-width: calc(100% - 40px); padding: 6px 10px; border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--ath-red) 40%, var(--ath-border-soft));
  background: var(--dsw-alias-bg-overlay); color: var(--ath-red);
  box-shadow: var(--ath-shadow-soft); font-size: 11px; pointer-events: none;
}
.ath-canvas-tools { flex-wrap: wrap; justify-content: flex-end; max-width: calc(100% - 20px); }
.ath-page-runs .ath-split > .ath-run-detail {
  overflow: hidden; display: flex; flex-direction: column; gap: 10px;
}
.ath-run-canvas { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
.ath-run-viewport { flex: 1 1 auto; min-height: 260px; }
.ath-run-node {
  --ath-status: var(--ath-gray);
  --ath-status-40: var(--ath-gray-40);
  --ath-status-ink: var(--ath-gray-ink);
}
.ath-run-node[data-group="succeeded"] {
  --ath-status: var(--ath-green);
  --ath-status-40: var(--ath-green-40);
  --ath-status-ink: var(--ath-green-ink);
}
.ath-run-node[data-group="running"] {
  --ath-status: var(--ath-yellow);
  --ath-status-40: var(--ath-yellow-40);
  --ath-status-ink: var(--ath-yellow-ink);
}
.ath-run-node[data-group="failed"] {
  --ath-status: var(--ath-red);
  --ath-status-40: var(--ath-red-40);
  --ath-status-ink: var(--ath-red-ink);
}
.ath-run-node[data-group="pending"] {
  --ath-status: var(--ath-gray);
  --ath-status-40: var(--ath-gray-40);
  --ath-status-ink: var(--ath-gray-ink);
}
.ath-run-node {
  border-color: color-mix(in srgb, var(--ath-status) 62%, #64748b);
  background: var(--ath-status-40);
  box-shadow: 0 1px 2px rgba(32, 43, 61, .05);
}
.ath-run-node[data-kind="dataset"] {
  background: color-mix(in srgb, var(--ath-dataset) 38%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--ath-dataset) 60%, #64748b);
}
.ath-run-node[data-kind="dataset"] .ath-node-sub { color: var(--ath-dataset-ink); }
.ath-run-node[data-kind="dataset"][data-selected="true"] {
  border-color: var(--ath-dataset);
  box-shadow: 0 0 0 2px var(--ath-dataset-40);
}
.ath-run-node[data-selected="true"] {
  border-color: #64748b;
  box-shadow: 0 0 0 2px rgba(100, 116, 139, .18);
}
.ath-run-node .ath-node-sub { color: var(--ath-status-ink); font-weight: 600; }
.ath-run-node .ath-node-head { border-bottom-color: color-mix(in srgb, var(--ath-status) 55%, #64748b); }
.ath-run-pulse {
  width: 7px; height: 7px; border-radius: 50%; flex: 0 0 auto; margin-left: auto;
  background: var(--ath-yellow);
  animation: ath-run-pulse 1.8s ease-out infinite;
}
.ath-run-port {
  width: 10px; height: 10px; border-width: 2px;
  border-color: var(--ath-status); background: var(--dsw-alias-bg-base);
  pointer-events: none;
}
.ath-run-port-output { pointer-events: auto; cursor: context-menu; }
.ath-run-port-output::after {
  content: ''; position: absolute; inset: -6px; border-radius: 50%;
}
.ath-run-edge { fill: none; stroke: var(--ath-edge); stroke-width: 1.5; }
.ath-run-legend {
  position: absolute; top: 10px; left: 12px; z-index: 6;
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  padding: 4px 8px; border: 1px solid var(--ath-border-soft); border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 88%, transparent);
  color: var(--dsw-alias-label-secondary); font-size: 10px; pointer-events: none;
}
.ath-run-legend-item { display: inline-flex; align-items: center; gap: 4px; }
.ath-run-legend-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--ath-gray); }
.ath-run-legend-dot[data-group="succeeded"] { background: var(--ath-green); }
.ath-run-legend-dot[data-group="running"] { background: var(--ath-yellow); }
.ath-run-legend-dot[data-group="failed"] { background: var(--ath-red); }
.ath-run-hint {
  position: absolute; left: 12px; bottom: 10px; z-index: 5;
  padding: 4px 7px; border-radius: 6px;
  background: color-mix(in srgb, var(--dsw-alias-bg-overlay) 84%, transparent);
  color: var(--dsw-alias-label-secondary); font-size: 10px; pointer-events: none;
}
.ath-run-nodebar {
  position: absolute; left: 12px; right: 12px; bottom: 10px; z-index: 7;
  display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 10px; align-items: center;
  padding: 8px 10px; border: 1px solid var(--ath-border-soft); border-radius: 10px;
  background: var(--dsw-alias-bg-overlay); box-shadow: var(--ath-shadow-soft);
}
.ath-run-nodebar-main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.ath-run-nodebar-title { font-size: 12px; }
.ath-run-nodebar-path {
  max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-secondary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10px;
}
.ath-run-nodebar-meta { color: var(--dsw-alias-label-secondary); font-size: 10px; }
.ath-run-nodebar-error { grid-column: 1 / -1; color: var(--ath-red); font-size: 10px; overflow-wrap: anywhere; }
.ath-output-menu, .ath-context-menu {
  position: fixed; z-index: 60; min-width: 180px; max-width: 260px;
  display: flex; flex-direction: column; gap: 2px; padding: 5px;
  border: 1px solid var(--ath-border-soft); border-radius: 9px;
  background: var(--dsw-alias-bg-overlay); box-shadow: 0 4px 12px rgba(24, 34, 48, .08);
}
.ath-output-menu-head {
  display: flex; flex-direction: column; gap: 2px;
  padding: 5px 8px 6px; border-bottom: 1px solid var(--ath-border-soft); margin-bottom: 2px;
  font-size: 10px; color: var(--dsw-alias-label-secondary);
}
.ath-output-menu-head code { font-size: 10px; color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.ath-output-menu button, .ath-context-menu button {
  appearance: none; border: 0; background: transparent; text-align: left; cursor: pointer;
  padding: 7px 9px; border-radius: 6px; font-size: 11.5px; color: var(--dsw-alias-label-primary);
}
.ath-output-menu button:hover, .ath-context-menu button:hover { background: var(--dsw-alias-bg-layer-2); }
.ath-context-menu button[data-danger="true"] { color: var(--ath-red); }
.ath-context-menu button[data-danger="true"]:hover { background: color-mix(in srgb, var(--ath-red) 10%, transparent); }
.ath-artifact-list {
  display: flex; flex-direction: column; gap: 5px;
  max-height: 52vh; overflow: auto; padding-right: 4px;
}
.ath-artifact-entry {
  display: flex; align-items: center; gap: 8px; width: 100%; text-align: left;
  padding: 7px 9px; border: 1px solid var(--ath-border-soft); border-radius: 7px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); cursor: pointer;
}
.ath-artifact-entry:hover { border-color: var(--ath-accent); background: var(--dsw-alias-bg-layer-2); }
.ath-artifact-kind { flex: 0 0 auto; }
.ath-artifact-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ath-artifact-entry .ath-hint { margin-left: auto; flex: 0 0 auto; }
.ath-run-nodebar .ath-btn { grid-column: 2; grid-row: 1; }
@keyframes ath-run-pulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--ath-yellow) 25%, transparent); }
  70% { box-shadow: 0 0 0 6px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}
.ath-inspector { display: flex; flex-direction: column; gap: 12px; }
.ath-section-title { margin: 0 0 2px; font-size: 12px; font-weight: 650; color: var(--dsw-alias-label-secondary); text-transform: none; }
.ath-param-row { display: grid; grid-template-columns: minmax(0, 1fr) 78px minmax(0, 1.1fr) 24px; gap: 6px; align-items: center; }
.ath-param-row + .ath-param-row { margin-top: 6px; }
.ath-dep-list { display: flex; flex-direction: column; gap: 6px; }
.ath-dep-row { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; font-size: 11.5px; background: var(--dsw-alias-bg-base); }
.ath-dep-row .ath-dep-arrow { color: var(--dsw-alias-label-secondary); }
.ath-dep-row .ath-icon-btn { margin-left: auto; }
.ath-edge-row { display: flex; align-items: center; gap: 8px; font-size: 11.5px; padding: 4px 0; }
.ath-edge-row code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); }
.ath-modal-backdrop {
  position: fixed; inset: 0; z-index: 1410;
  display: flex; align-items: flex-start; justify-content: center;
  padding: 8vh 16px 16px;
  background: rgba(31, 35, 41, .28);
  backdrop-filter: blur(2px);
}
.ath-modal {
  width: min(620px, 100%); max-height: 84vh; display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--ath-border-soft); border-radius: 14px;
  box-shadow: 0 10px 30px rgba(31, 35, 41, .16);
  overflow: hidden;
}
.ath-modal[data-wide="true"] { width: min(860px, 100%); }
.ath-modal.ath-resource-modal { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.ath-resource-modal .ath-modal-head { border-bottom-color: var(--dsw-alias-border-l1); }
.ath-resource-modal .ath-modal-head h3 { color: var(--dsw-alias-label-primary); }
.ath-resource-modal .ath-modal-foot { background: var(--dsw-alias-bg-layer-1); border-top-color: var(--dsw-alias-border-l1); }
.ath-resource-modal .ath-label { color: var(--dsw-alias-label-secondary); }
.ath-resource-modal .ath-hint { color: var(--dsw-alias-label-secondary); }
.ath-resource-modal .ath-chip { color: var(--dsw-alias-label-secondary); }
.ath-resource-modal .ath-chip[data-active="true"] {
  color: var(--ath-accent-strong); background: var(--ath-accent-soft);
  border-color: color-mix(in srgb, var(--ath-accent) 35%, var(--dsw-alias-border-l1));
}
.ath-resource-modal .ath-asset-chip { background: var(--dsw-alias-bg-layer-2); }
.ath-resource-modal .ath-btn-ghost { color: var(--dsw-alias-label-secondary); }
.ath-resource-modal .ath-icon-btn { color: var(--dsw-alias-label-secondary); }
.ath-resource-modal .ath-icon-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l1); }
.ath-resource-modal .ath-input,
.ath-resource-modal .ath-select { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l1); }
.ath-resource-config-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.ath-resource-config {
  padding: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2); box-shadow: none;
}
.ath-resource-config-wide { grid-column: 1 / -1; }
.ath-resource-config-head { display: flex; align-items: center; gap: 6px; margin-bottom: 7px; }
.ath-resource-config-head .ath-section-title { margin: 0; font-size: 12px; color: var(--dsw-alias-label-primary); }
.ath-resource-config-head .ath-hint { margin-left: auto; }
.ath-resource-config-head .ath-icon-btn { width: 22px; height: 22px; }
.ath-resource-config-row {
  display: grid; grid-template-columns: minmax(0, 1fr) 76px 22px;
  gap: 5px; align-items: center;
}
.ath-resource-config-row + .ath-resource-config-row { margin-top: 5px; }
.ath-resource-config-row .ath-input { min-width: 0; }
.ath-resource-config .ath-hint { margin-top: 2px; }
.ath-modal-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.ath-modal-head h3 { margin: 0; font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
.ath-modal-head .ath-icon-btn { margin-left: auto; }
.ath-modal-body { padding: 14px; overflow: auto; }
.ath-modal-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 11px 14px; border-top: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.ath-log-pre {
  margin: 0; min-height: 240px; max-height: 52vh; overflow: auto;
  padding: 11px 12px; border-radius: 8px;
  background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere;
  color: var(--dsw-alias-label-primary);
}
.ath-toasts { position: fixed; right: 20px; bottom: 20px; z-index: 1420; display: flex; flex-direction: column; gap: 7px; max-width: 380px; pointer-events: none; }
.ath-toast {
  display: flex; align-items: flex-start; gap: 8px;
  padding: 9px 12px; border-radius: 9px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-overlay); color: var(--dsw-alias-label-primary);
  box-shadow: 0 4px 14px rgba(15, 23, 42, .10); font-size: 11.5px;
  animation: ath-toast-in .16s ease-out;
}
.ath-toast[data-kind="error"] { border-color: color-mix(in srgb, var(--ath-red) 40%, var(--dsw-alias-border-l1)); color: var(--ath-red); }
.ath-toast-dot { width: 6px; height: 6px; border-radius: 50%; margin-top: 5px; flex: 0 0 auto; background: var(--ath-green); }
.ath-toast[data-kind="error"] .ath-toast-dot { background: var(--ath-red); }
.ath-nav-icon { display: block; }
@keyframes ath-spin { to { transform: rotate(360deg); } }
@keyframes ath-toast-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 980px) {
  .ath-split { grid-template-columns: minmax(0, 1fr); }
  .ath-editor { grid-template-columns: minmax(0, 1fr); }
  .ath-page-editor .ath-editor { grid-template-columns: minmax(0, 1fr); }
  .ath-editor-resizer, .ath-palette-resizer { display: none; }
  .ath-palette { height: auto !important; max-height: 46vh; }
  .ath-page-editor { overflow: auto; }
  .ath-page-editor .ath-editor { flex: 0 0 auto; }
  .ath-page-runs { overflow: auto; }
  .ath-page-runs .ath-split { flex: 0 0 auto; }
  .ath-page-runs .ath-split > div { overflow: visible; }
  .ath-page-runs .ath-run-list { overflow: visible; }
  .ath-editor-side { overflow: visible; }
  .ath-inspector { overflow: visible; }
  .ath-canvas-viewport { min-height: 55vh; }
  .ath-node-row { grid-template-columns: minmax(120px, 1.4fr) minmax(90px, 1fr) 78px 60px 52px; }
  .ath-node-row > :nth-child(5) { display: none; }
  .ath-workspace { max-width: 180px; }
}
@media (max-width: 720px) {
  .ath-canvas-hint { display: none; }
  .ath-canvas-viewport { height: auto; min-height: 60vh; }
  .ath-page { padding: 12px; }
  .ath-editor-meta { grid-template-columns: minmax(0, 1fr); }
  .ath-type-grid { grid-template-columns: minmax(0, 1fr); }
  .ath-resource-config-grid { grid-template-columns: minmax(0, 1fr); }
  .ath-resource-config-wide { grid-column: auto; }
  .ath-brand-sub { display: none; }
  .ath-workspace {
    max-width: none; padding: 0; border: 0; background: transparent;
  }
  .ath-workspace span { display: none; }
  .ath-topbar { padding: 10px 12px; }
  .ath-node-row { grid-template-columns: minmax(110px, 1.4fr) 84px 56px 52px; }
  .ath-node-row > :nth-child(2), .ath-node-row > :nth-child(4) { display: none; }
  .ath-grid-2 { grid-template-columns: minmax(0, 1fr); }
}
/* ---------------------------------------------------------- 节点风格 C：白底 + 左侧 8 色类型色条；运行画布用底色表示状态 */
.ath-node-card {
  --ath-node-rail: #35bd4b;
  --ath-node-rail-ink: #1f2329;
  border: 1px solid #dee0e3;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(31, 35, 41, .06);
}
.ath-node-card::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--ath-node-rail);
  border-radius: 7px 0 0 7px;
  pointer-events: none;
  z-index: 0;
}
.ath-node-card[data-kind="dataset"] {
  border-color: #dee0e3;
  background: #fff;
}
.ath-node-card[data-kind="dataset"] .ath-node-head {
  border-bottom-color: color-mix(in srgb, var(--ath-node-rail) 18%, transparent);
}
.ath-node-card[data-kind="dataset"] .ath-node-tag {
  color: var(--ath-node-rail-ink);
}
.ath-node-card[data-role="input"] {
  --ath-node-rail: #336df4;
}
.ath-node-card[data-role="process"] {
  --ath-node-rail: #35bd4b;
}
.ath-node-card[data-role="validate"] {
  --ath-node-rail: #f54a45;
}
.ath-node-card[data-role="transform"] {
  --ath-node-rail: #ffc60a;
}
.ath-node-card[data-role="aggregate"] {
  --ath-node-rail: #1fa18f;
}
.ath-node-card[data-role="output"] {
  --ath-node-rail: #db7018;
}
.ath-node-card[data-role="notify"] {
  --ath-node-rail: #df58a5;
}
.ath-node-card[data-role="subgraph"] {
  --ath-node-rail: #8c55ec;
}
.ath-node-card .ath-node-head {
  border-bottom-color: color-mix(in srgb, var(--ath-node-rail) 18%, transparent);
}
.ath-node-card:hover {
  border-color: color-mix(in srgb, var(--ath-node-rail) 55%, #8f959e);
}
.ath-node-card .ath-node-tag {
  color: var(--ath-node-rail-ink);
  border-color: color-mix(in srgb, var(--ath-node-rail) 38%, #dee0e3);
  background: color-mix(in srgb, var(--ath-node-rail) 8%, #fff);
  border-radius: 999px;
  padding: 0 5px;
}
.ath-node-card .ath-node-title {
  color: #1f2329;
}
.ath-node-card .ath-node-sub {
  color: #646a73;
}
.ath-node-card .ath-node-id,
.ath-node-card .ath-node-kv {
  color: #646a73;
}
.ath-node-card .ath-port-dot {
  border-color: var(--ath-node-rail);
}
.ath-node-card .ath-port-dot.ath-port-required {
  border-color: var(--ath-node-rail);
  background: color-mix(in srgb, var(--ath-node-rail) 12%, #fff);
}
.ath-node-card[data-selected="true"] {
  border-color: var(--ath-node-rail);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ath-node-rail) 26%, transparent);
}

/* 运行画布：底色统一白色；左侧色条表示类型，右上圆点表示状态 */
.ath-node-card.ath-run-node[data-group="succeeded"] {
  --ath-status: #35bd4b;
  --ath-status-ink: #32a645;
}
.ath-node-card.ath-run-node[data-group="running"] {
  --ath-status: #ffc60a;
  --ath-status-ink: #8a5d00;
}
.ath-node-card.ath-run-node[data-group="failed"] {
  --ath-status: #f54a45;
  --ath-status-ink: #f54a45;
}
.ath-node-card.ath-run-node[data-group="pending"] {
  --ath-status: #8f959e;
  --ath-status-ink: #646a73;
}
.ath-node-card.ath-run-node[data-group="dataset"] {
  --ath-status: #8f959e;
  --ath-status-ink: #646a73;
}
.ath-node-card.ath-run-node {
  border-color: #dee0e3;
  background: #fff;
}
.ath-node-card.ath-run-node:hover {
  border-color: #8f959e;
}
.ath-node-card.ath-run-node .ath-node-head {
  padding-right: 22px;
  border-bottom-color: color-mix(in srgb, var(--ath-node-rail) 18%, transparent);
}
.ath-node-card.ath-run-node .ath-node-sub {
  color: var(--ath-status-ink);
  font-weight: 600;
}
.ath-node-card.ath-run-node[data-kind="dataset"] .ath-node-sub {
  color: var(--ath-node-rail-ink);
}
.ath-node-card.ath-run-node .ath-port-dot {
  border-color: var(--ath-node-rail);
}
.ath-node-card.ath-run-node[data-selected="true"] {
  border-color: var(--ath-node-rail);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ath-node-rail) 26%, transparent);
}
.ath-node-card.ath-run-node[data-kind="dataset"]:hover {
  border-color: #8f959e;
}
.ath-run-status-dot {
  position: absolute;
  top: 9px;
  right: 9px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ath-status);
  box-shadow: 0 0 0 2px #fff, 0 0 0 3px color-mix(in srgb, var(--ath-status) 24%, transparent);
  z-index: 3;
}
.ath-node-card.ath-run-node[data-group="running"] .ath-run-status-dot {
  animation: ath-run-pulse 1.8s ease-out infinite;
}
    `;

// ---- client/src/30-utils.js ----
    // ---------------------------------------------------------- 工具

    function fill(template, values) {
      return String(template == null ? '' : template).replace(/\{(\w+)\}/g, (match, key) =>
        values && values[key] !== undefined ? String(values[key]) : match,
      );
    }

    function tr(t, key, values) {
      return values ? fill(t(key), values) : t(key);
    }

    function pad(value) {
      return String(value).padStart(2, '0');
    }

    function formatDateTime(ms) {
      if (!ms) return '—';
      const date = new Date(ms);
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function formatDuration(start, end) {
      if (!start) return '—';
      const ms = Math.max(0, (end || Date.now()) - start);
      if (ms < 1000) return `${Math.round(ms)}ms`;
      if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
      // 先四舍五入到整秒再拆分钟，避免出现「1m 60s」。
      const totalSeconds = Math.round(ms / 1000);
      const minutes = Math.floor(totalSeconds / 60);
      const seconds = totalSeconds % 60;
      return `${minutes}m ${seconds}s`;
    }

    function statusText(t, status) {
      return t(`status.${status}`);
    }

    /**
     * 画布坐标：只有明确写下的数字才算「已定位」。
     * null / 空串表示交给自动布局，不能用 Number(null) === 0 当成原点。
     */
    function coordinateOf(value) {
      if (value === null || value === undefined || value === '') return null;
      const number = Number(value);
      return Number.isFinite(number) ? number : null;
    }

    /** 删除节点后，把指向这些节点的子图端口暴露一并去掉。 */
    function pruneExposuresForNodes(graph, nodeIds) {
      const removed = new Set(nodeIds);
      const keep = (item) => !removed.has(item.nodeId);
      return {
        ...graph,
        exposedInputs: (graph.exposedInputs || []).filter(keep),
        exposedOutputs: (graph.exposedOutputs || []).filter(keep),
      };
    }

    /** 节点更换模块后，去掉这个节点上已经不存在端口的暴露。 */
    function pruneExposuresForPorts(graph, nodeId, inputs, outputs) {
      const keeps = (list, ports) =>
        (list || []).filter((item) => item.nodeId !== nodeId || (ports || []).includes(item.port));
      return {
        ...graph,
        exposedInputs: keeps(graph.exposedInputs, inputs),
        exposedOutputs: keeps(graph.exposedOutputs, outputs),
      };
    }

    /** 实例的状态由它的执行单元决定：任一单元失败即算失败，其余沿用实例自身的状态。 */
    function instanceStatus(run) {
      if (!run) return 'pending';
      if ((run.nodes || []).some((node) => node.status === 'failed')) return 'failed';
      return run.status;
    }

    function environmentLabel(t, environment) {
      if (!environment) return '';
      if (environment.builtin && environment.id === 'local') return t('environment.local');
      return environment.name || environment.id;
    }

    function environmentHint(t, environment) {
      if (!environment) return '';
      if (environment.builtin && environment.id === 'local') return t('environment.localHint');
      return environment.description || '';
    }

    /** 在环境目录里找名字；目录里没有时退回节点快照里的名字。 */
    function environmentName(t, environments, environmentId, fallback) {
      const environment = (environments || []).find((item) => item.id === environmentId);
      if (environment) return environmentLabel(t, environment);
      return fallback || environmentId || t('environment.local');
    }

    function executorLabel(t, executorId) {
      return executorId === 'local' ? t('executor.local') : executorId || t('executor.local');
    }

    const ATH_VALUE_TYPES = ['string', 'number', 'boolean', 'json', 'file', 'directory'];
    const ATH_PARAM_TYPES = ['string', 'number', 'boolean', 'json'];

    function portTypesCompatible(fromType, toType) {
      if (fromType === toType) return true;
      return toType === 'string' && ['number', 'boolean', 'json'].includes(fromType);
    }

    function portTypeHint(t, name, type) {
      return `${name} · ${t(`modules.type.${type || 'string'}`)}`;
    }

    function paramsToRows(params, types) {
      return Object.entries(params || {}).map(([key, value]) => ({
        key,
        value: String(value),
        type: (types && types[key]) || 'string',
      }));
    }

    function rowsToParams(rows) {
      const params = {};
      for (const row of rows) {
        const key = String(row.key || '').trim();
        if (!key) continue;
        params[key] = row.value;
      }
      return params;
    }

    function rowsToParamTypes(rows) {
      const types = {};
      for (const row of rows) {
        const key = String(row.key || '').trim();
        if (!key) continue;
        types[key] = row.type || 'string';
      }
      return types;
    }

    function uniqueNodeId(graph, base) {
      const taken = new Set(graph.nodes.map((node) => node.id));
      let index = 1;
      let id = `${base}-${index}`;
      while (taken.has(id)) {
        index += 1;
        id = `${base}-${index}`;
      }
      return id;
    }

    const NODE_ROLE_IDS = [
      'input',
      'process',
      'validate',
      'transform',
      'aggregate',
      'output',
      'notify',
      'subgraph',
    ];

    function effectiveNodeRole(node, module) {
      const role = node && NODE_ROLE_IDS.includes(node.role) ? node.role : '';
      if (role) return role;
      if (module && module.kind === 'dataset') return 'input';
      if (module && module.kind === 'graph') return 'subgraph';
      return 'process';
    }

    function readLayoutPreference() {
      try {
        return localStorage.getItem('aether.layout') === 'horizontal' ? 'horizontal' : 'vertical';
      } catch {
        return 'vertical';
      }
    }

    function writeLayoutPreference(direction) {
      try {
        localStorage.setItem('aether.layout', direction === 'horizontal' ? 'horizontal' : 'vertical');
      } catch {
        // localStorage may be unavailable; layout still works for this tab.
      }
    }


    function clone(value) {
      return JSON.parse(JSON.stringify(value));
    }

    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || '');
          resolve(text.slice(text.indexOf(',') + 1));
        };
        reader.onerror = () => reject(reader.error || new Error('读取文件失败'));
        reader.readAsDataURL(file);
      });
    }

    /** 在已有对象里找一个不重复的名称；重名时追加序号。 */
    function uniqueName(base, items) {
      const taken = new Set((items || []).map((item) => String(item.name || '').toLowerCase()));
      const stem = String(base || '').trim() || 'item';
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const candidate = `${stem} ${index}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem} ${Date.now().toString(36)}`;
    }

    function uniquePortName(base, names) {
      const taken = new Set((names || []).map((name) => String(name || '').toLowerCase()));
      const stem = String(base || '').trim().slice(0, 40) || 'port';
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const suffix = `_${index}`;
        const candidate = `${stem.slice(0, 40 - suffix.length)}${suffix}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem.slice(0, 30)}_${Date.now().toString(36)}`;
    }

    function uniqueExperimentName(base, graphs, suffix) {
      const taken = new Set((graphs || []).map((graph) => String(graph.name || '').toLowerCase()));
      const stem = `${String(base || 'experiment').trim()} · ${suffix}`.slice(0, 110);
      if (!taken.has(stem.toLowerCase())) return stem;
      for (let index = 2; index < 1000; index += 1) {
        const candidate = `${stem} ${index}`;
        if (!taken.has(candidate.toLowerCase())) return candidate;
      }
      return `${stem} ${Date.now().toString(36)}`;
    }

    function graphReferencePath(graphs, startId, targetId) {
      if (!startId || !targetId) return null;
      const refs = new Map(
        (graphs || []).map((graph) => [
          graph.id,
          Array.isArray(graph.references) ? graph.references : [],
        ]),
      );
      const queue = [[startId]];
      const seen = new Set();
      while (queue.length) {
        const path = queue.shift();
        const id = path[path.length - 1];
        if (id === targetId) return path;
        if (seen.has(id)) continue;
        seen.add(id);
        for (const child of refs.get(id) || []) {
          if (!seen.has(child)) queue.push([...path, child]);
        }
      }
      return null;
    }

    /** 本地分层；有环时返回 null，画布退回单列布局。 */
    function localLayers(graph) {
      const ids = new Set(graph.nodes.map((node) => node.id));
      const deps = new Map(graph.nodes.map((node) => [node.id, []]));
      const out = new Map(graph.nodes.map((node) => [node.id, []]));
      for (const edge of graph.edges) {
        if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to) continue;
        deps.get(edge.to).push(edge.from);
        out.get(edge.from).push(edge.to);
      }
      const indegree = new Map(graph.nodes.map((node) => [node.id, deps.get(node.id).length]));
      const queue = graph.nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
      const order = [];
      while (queue.length) {
        const id = queue.shift();
        order.push(id);
        for (const next of out.get(id) || []) {
          const left = indegree.get(next) - 1;
          indegree.set(next, left);
          if (left === 0) queue.push(next);
        }
      }
      if (order.length !== graph.nodes.length) return null;
      const depth = new Map();
      for (const id of order) {
        const parents = deps.get(id) || [];
        depth.set(id, parents.length ? Math.max(...parents.map((parent) => (depth.get(parent) || 0) + 1)) : 0);
      }
      const layers = [];
      for (const id of order) {
        const index = depth.get(id) || 0;
        if (!layers[index]) layers[index] = [];
        layers[index].push(id);
      }
      return layers;
    }

// ---- client/src/40-widgets.js ----
    // ---------------------------------------------------------- 小部件

    function NavIcon({ size = 20 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          'aria-hidden': 'true',
          focusable: 'false',
          className: 'ath-nav-icon',
        },
        h('rect', {
          x: 1,
          y: 1,
          width: 22,
          height: 22,
          rx: 5.5,
          fill: '#fff',
          stroke: '#000',
          strokeWidth: 1.6,
        }),
        h(
          'g',
          { fill: 'none', stroke: '#000', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('path', { d: 'M6.8 7.5h10.4' }),
          h('path', { d: 'M17.2 7.5 12 16.9' }),
          h('path', { d: 'M6.8 7.5 12 16.9' }),
        ),
        h(
          'g',
          { fill: '#fff', stroke: '#000', strokeWidth: 1.2 },
          h('circle', { cx: 6.8, cy: 7.5, r: 2.1 }),
          h('circle', { cx: 17.2, cy: 7.5, r: 2.1 }),
          h('circle', { cx: 12, cy: 16.9, r: 2.1 }),
        ),
        h(
          'g',
          { fill: '#000' },
          h('circle', { cx: 6.8, cy: 7.5, r: 0.55 }),
          h('circle', { cx: 17.2, cy: 7.5, r: 0.55 }),
          h('circle', { cx: 12, cy: 16.9, r: 0.55 }),
        ),
      );
    }

    // 和插件 icon.svg 完全同源的品牌图标：黑边白底 + 黑色 DAG。
    function AetherLogo({ size = 28 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 64 64',
          'aria-hidden': 'true',
          focusable: 'false',
          className: 'ath-logo-svg',
        },
        h('rect', { x: 2, y: 2, width: 60, height: 60, rx: 16, fill: '#fff', stroke: '#000', strokeWidth: 3 }),
        h(
          'g',
          { fill: 'none', stroke: '#000', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' },
          h('path', { d: 'M18 20h28' }),
          h('path', { d: 'M46 20 32 45' }),
          h('path', { d: 'M18 20 32 45' }),
        ),
        h(
          'g',
          { fill: '#fff', stroke: '#000', strokeWidth: 2.4 },
          h('circle', { cx: 18, cy: 20, r: 5.2 }),
          h('circle', { cx: 46, cy: 20, r: 5.2 }),
          h('circle', { cx: 32, cy: 45, r: 5.2 }),
        ),
        h(
          'g',
          { fill: '#000' },
          h('circle', { cx: 18, cy: 20, r: 1.5 }),
          h('circle', { cx: 46, cy: 20, r: 1.5 }),
          h('circle', { cx: 32, cy: 45, r: 1.5 }),
        ),
      );
    }

    function TypeSelect({ t, value, onChange, paramOnly = false, disabled = false }) {
      const options = paramOnly ? ATH_PARAM_TYPES : ATH_VALUE_TYPES;
      return h(
        'select',
        {
          className: 'ath-select ath-type-select',
          value: options.includes(value) ? value : 'string',
          title: t('modules.typeLabel'),
          disabled,
          onChange: (event) => onChange(event.target.value),
        },
        options.map((type) =>
          h('option', { key: type, value: type }, t(`modules.type.${type}`)),
        ),
      );
    }

    function ParamsEditor({ t, value, types, onChange, lockTypes = false }) {
      const [rows, setRows] = useState(() => paramsToRows(value, types));
      const update = (next) => {
        setRows(next);
        onChange(rowsToParams(next), rowsToParamTypes(next));
      };
      return h(
        'div',
        null,
        rows.length
          ? rows.map((row, index) =>
              h(
                'div',
                // 只用行序号当 key：把参数名放进 key 会让每次输入都重建整行、丢掉输入焦点。
                { className: 'ath-param-row', key: index },
                h('input', {
                  className: 'ath-input ath-mono',
                  type: 'text',
                  value: row.key,
                  placeholder: t('common.paramKey'),
                  spellCheck: false,
                  onChange: (event) => {
                    const next = rows.slice();
                    next[index] = { ...row, key: event.target.value };
                    update(next);
                  },
                }),
                h(TypeSelect, {
                  t,
                  value: row.type,
                  paramOnly: true,
                  disabled: lockTypes,
                  onChange: (type) => {
                    const next = rows.slice();
                    next[index] = { ...row, type };
                    update(next);
                  },
                }),
                h('input', {
                  className: 'ath-input',
                  type: 'text',
                  value: row.value,
                  placeholder: t('common.paramValue'),
                  onChange: (event) => {
                    const next = rows.slice();
                    next[index] = { ...row, value: event.target.value };
                    update(next);
                  },
                }),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ath-icon-btn',
                    title: t('action.remove'),
                    'aria-label': t('action.remove'),
                    onClick: () => update(rows.filter((_, position) => position !== index)),
                  },
                  '×',
                ),
              ),
            )
          : h('div', { className: 'ath-hint' }, t('common.noParams')),
        h(
          'div',
          { style: { marginTop: 8 } },
          h(
            'button',
            {
              type: 'button',
              className: 'ath-btn ath-btn-ghost',
              onClick: () => update([...rows, { key: '', value: '', type: 'string' }]),
            },
            t('common.addParam'),
          ),
        ),
      );
    }

    function PortsEditor({ t, label, ports, types, onChange, requiredPorts, requiredMode = false }) {
      const rows = Array.isArray(ports) ? ports : [];
      const typeMap = types && typeof types === 'object' ? types : {};
      const required = new Set(Array.isArray(requiredPorts) ? requiredPorts : []);
      return h(
        'div',
        { className: 'ath-field' },
        h('label', { className: 'ath-label' }, label),
        rows.map((port, index) =>
          h(
            'div',
            {
              className: `ath-port-edit-row${requiredMode ? ' ath-port-edit-row-required' : ''}`,
              key: index,
            },
            h('input', {
              className: 'ath-input ath-mono',
              type: 'text',
              value: port,
              maxLength: 40,
              placeholder: t('modules.portPlaceholder'),
              onChange: (event) => {
                const next = rows.slice();
                const previous = next[index];
                next[index] = event.target.value;
                const nextRequired = new Set(required);
                if (previous !== event.target.value && required.has(previous)) {
                  nextRequired.delete(previous);
                  if (event.target.value) nextRequired.add(event.target.value);
                }
                const nextTypes = { ...typeMap };
                if (previous !== event.target.value) {
                  const previousType = nextTypes[previous] || 'string';
                  delete nextTypes[previous];
                  if (event.target.value) nextTypes[event.target.value] = previousType;
                }
                onChange(next, [...nextRequired], nextTypes);
              },
            }),
            h(TypeSelect, {
              t,
              value: typeMap[port] || 'string',
              onChange: (type) => {
                const nextTypes = { ...typeMap };
                if (port) nextTypes[port] = type;
                onChange(rows, [...required], nextTypes);
              },
            }),
            requiredMode
              ? h(
                  'label',
                  { className: 'ath-port-required', title: t('modules.requiredInputHint') },
                  h('input', {
                    type: 'checkbox',
                    checked: required.has(port),
                    disabled: !port,
                    onChange: (event) => {
                      const nextRequired = new Set(required);
                      if (event.target.checked) nextRequired.add(port);
                      else nextRequired.delete(port);
                      onChange(rows, [...nextRequired], typeMap);
                    },
                  }),
                  h('span', null, t('modules.requiredInput')),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'ath-icon-btn',
                title: t('action.remove'),
                'aria-label': t('action.remove'),
                onClick: () => {
                  const removed = rows[index];
                  const nextRequired = new Set(required);
                  nextRequired.delete(removed);
                  const nextTypes = { ...typeMap };
                  delete nextTypes[removed];
                  onChange(
                    rows.filter((_, position) => position !== index),
                    [...nextRequired],
                    nextTypes,
                  );
                },
              },
              '×',
            ),
          ),
        ),
        rows.length ? null : h('div', { className: 'ath-hint' }, t('canvas.none')),
        requiredMode && rows.length
          ? h('div', { className: 'ath-hint', style: { marginTop: 2 } }, t('modules.requiredInputHint'))
          : null,
        h(
          'button',
          {
            type: 'button',
            className: 'ath-btn ath-btn-ghost',
            onClick: () => {
              const next = [...rows, ''];
              onChange(next, [...required], typeMap);
            },
            style: { alignSelf: 'flex-start', marginTop: 6 },
          },
          t('modules.addPort'),
        ),
      );
    }

    // 叠开的弹窗只有最上层响应 Esc，避免一次关掉两层。
    const MODAL_STACK = [];
    let modalSeq = 0;

    function Modal({ t, title, children, footer, onClose, wide = false, className = '' }) {
      const closeRef = useRef(onClose);
      closeRef.current = onClose;
      const stackIdRef = useRef(null);
      if (stackIdRef.current === null) {
        modalSeq += 1;
        stackIdRef.current = `modal-${modalSeq}`;
      }
      useEffect(() => {
        const id = stackIdRef.current;
        MODAL_STACK.push(id);
        const onKey = (event) => {
          if (event.key !== 'Escape') return;
          if (MODAL_STACK[MODAL_STACK.length - 1] !== id) return;
          closeRef.current();
        };
        document.addEventListener('keydown', onKey);
        return () => {
          document.removeEventListener('keydown', onKey);
          const index = MODAL_STACK.lastIndexOf(id);
          if (index >= 0) MODAL_STACK.splice(index, 1);
        };
      }, []);
      return h(
        'div',
        {
          className: 'ath-modal-backdrop',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose();
          },
        },
        h(
          'div',
          {
            className: `ath-modal${className ? ` ${className}` : ''}`,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
            'data-wide': wide ? 'true' : 'false',
          },
          h(
            'div',
            { className: 'ath-modal-head' },
            h('h3', null, title),
            h('button', { type: 'button', className: 'ath-icon-btn', onClick: onClose, 'aria-label': t('action.close') }, '×'),
          ),
          h('div', { className: 'ath-modal-body' }, children),
          footer ? h('div', { className: 'ath-modal-foot' }, footer) : null,
        ),
      );
    }

    function ConfirmDialog({ t, dialog, onCancel, onConfirm, busy }) {
      if (!dialog) return null;
      return h(
        Modal,
        {
          t,
          title: dialog.title,
          onClose: busy ? () => {} : onCancel,
          footer: [
            h(
              'button',
              { key: 'cancel', type: 'button', className: 'ath-btn', disabled: busy, onClick: onCancel },
              t('action.cancel'),
            ),
            h(
              'button',
              {
                key: 'confirm',
                type: 'button',
                className: 'ath-btn ath-btn-primary',
                disabled: busy,
                onClick: onConfirm,
              },
              busy ? t('common.loading') : dialog.confirmLabel || t('action.confirm'),
            ),
          ],
        },
        h('div', { style: { fontSize: 12.5, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'pre-wrap' } }, dialog.body),
      );
    }

    function ContextMenu({ menu, onClose }) {
      const closeRef = useRef(onClose);
      const menuRef = useRef(null);
      closeRef.current = onClose;
      useEffect(() => {
        if (!menu) return undefined;
        const first = menuRef.current && menuRef.current.querySelector('button');
        if (first) first.focus({ preventScroll: true });
        const close = () => closeRef.current();
        const onKey = (event) => {
          if (event.key === 'Escape') close();
        };
        window.addEventListener('pointerdown', close);
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', close);
        window.addEventListener('wheel', close, { passive: true });
        return () => {
          window.removeEventListener('pointerdown', close);
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('resize', close);
          window.removeEventListener('wheel', close);
        };
      }, [menu]);
      if (!menu) return null;
      return h(
        'div',
        {
          ref: menuRef,
          className: 'ath-context-menu',
          role: 'menu',
          style: { left: menu.x, top: menu.y },
          onPointerDown: (event) => event.stopPropagation(),
          onContextMenu: (event) => event.preventDefault(),
        },
        menu.items
          .filter(Boolean)
          .map((item, index) =>
            h(
              'button',
              {
                key: item.key || String(index),
                type: 'button',
                role: 'menuitem',
                'data-danger': item.danger ? 'true' : 'false',
                disabled: item.disabled,
                onClick: () => {
                  closeRef.current();
                  item.onSelect();
                },
              },
              item.label,
            ),
          ),
      );
    }

    function Toasts({ toasts }) {
      return h(
        'div',
        { className: 'ath-toasts' },
        toasts.map((toast) =>
          h(
            'div',
            { className: 'ath-toast', 'data-kind': toast.kind || 'success', key: toast.id },
            h('i', { className: 'ath-toast-dot' }),
            h('span', null, toast.message),
          ),
        ),
      );
    }

    function EmptyState({ title, hint, action }) {
      return h(
        'div',
        { className: 'ath-empty' },
        h('strong', null, title),
        hint ? h('span', null, hint) : null,
        action || null,
      );
    }

function WorkspaceDialog({ t, current, onClose, onSubmit, onExport, onImport, busy }) {
  const [pathValue, setPathValue] = useState(current || '');
  const [ioError, setIoError] = useState('');
  const importInputRef = useRef(null);

  const handleImportFile = async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    setIoError('');
    try {
      const text = await file.text();
      const bundle = JSON.parse(text);
      await onImport(bundle);
    } catch (error) {
      setIoError(error && error.message ? error.message : String(error));
    } finally {
      if (importInputRef.current) importInputRef.current.value = '';
    }
  };

  return h(
    Modal,
    {
      t,
      title: t('workspace.title'),
      onClose: busy ? () => {} : onClose,
      footer: [
        h('button', { key: 'cancel', type: 'button', className: 'ath-btn', onClick: onClose, disabled: busy }, t('action.cancel')),
        h(
          'button',
          {
            key: 'apply',
            type: 'button',
            className: 'ath-btn ath-btn-primary',
            disabled: busy || !pathValue.trim(),
            onClick: () => onSubmit(pathValue.trim()),
          },
          busy ? t('workspace.busy') : t('workspace.apply'),
        ),
      ],
    },
    h(
      'div',
      { className: 'ath-field' },
      h('label', { className: 'ath-label' }, t('workspace.pathLabel')),
      h('input', {
        className: 'ath-input ath-mono',
        type: 'text',
        value: pathValue,
        spellCheck: false,
        placeholder: 'D:\\workspaces\\aether',
        onChange: (event) => setPathValue(event.target.value),
      }),
      h('div', { className: 'ath-hint' }, t('workspace.pathHint')),
    ),
    h('div', { className: 'ath-hint' }, `${t('workspace.current')}: ${current || ''}`),
    h(
      'div',
      { className: 'ath-card', style: { marginTop: 14 } },
      h('h4', { className: 'ath-section-title' }, t('workspace.ioTitle')),
      h(
        'div',
        { className: 'ath-actions', style: { marginTop: 8 } },
        h(
          'button',
          {
            type: 'button',
            className: 'ath-btn ath-btn-ghost',
            onClick: () => onExport(),
          },
          t('workspace.export'),
        ),
      ),
      h(
        'div',
        { className: 'ath-actions', style: { marginTop: 8 } },
        h(
          'button',
          {
            type: 'button',
            className: 'ath-btn ath-btn-ghost',
            onClick: () => {
              if (importInputRef.current) importInputRef.current.click();
            },
          },
          t('workspace.import'),
        ),
        h('input', {
          ref: importInputRef,
          type: 'file',
          accept: 'application/json,.json',
          style: { display: 'none' },
          onChange: (event) => void handleImportFile(event),
        }),
      ),
      h('div', { className: 'ath-hint' }, t('workspace.ioHint')),
      ioError ? h('div', { className: 'ath-error' }, ioError) : null,
    ),
  );
}

// ---- client/src/50-run-views.js ----
    // ---------------------------------------------------------- 实验

    function LogModal({ t, runId, node, onClose }) {
      const [stream, setStream] = useState('out');
      const [text, setText] = useState('');
      const [loading, setLoading] = useState(true);
      const [failed, setFailed] = useState('');
      // 切换 stdout/stderr 或连续刷新时只认最后一次请求，避免旧响应覆盖新内容。
      const requestRef = useRef(0);

      const load = useCallback(
        async (nextStream = stream) => {
          const requestId = (requestRef.current += 1);
          setLoading(true);
          setFailed('');
          // 切换日志流时先清空旧内容，避免复制按钮拿到上一条流的内容。
          setText('');
          try {
            const response = await fetch(
              `${API}/experiments/logs?run=${encodeURIComponent(runId)}&node=${encodeURIComponent(node.path)}&stream=${nextStream}`,
              { cache: 'no-store', credentials: 'same-origin' },
            );
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const nextText = await response.text();
            if (requestRef.current !== requestId) return;
            setText(nextText);
          } catch (error) {
            if (requestRef.current !== requestId) return;
            setFailed(String(error && error.message ? error.message : error));
          } finally {
            if (requestRef.current === requestId) setLoading(false);
          }
        },
        [runId, node.path, stream],
      );

      useEffect(() => {
        void load(stream);
      }, [runId, node.path, stream]);

      const copy = async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          // 剪贴板不可用时静默失败，日志仍然可见。
        }
      };

      return h(
        Modal,
        {
          t,
          wide: true,
          title: `${t('log.title')} · ${node.label || node.path}`,
          onClose,
          footer: [
            h(
              'button',
              {
                key: 'copy',
                type: 'button',
                className: 'ath-btn ath-btn-ghost',
                disabled: loading || Boolean(failed) || !text,
                onClick: () => void copy(),
              },
              t('log.copy'),
            ),
            h('button', { key: 'refresh', type: 'button', className: 'ath-btn', onClick: () => void load(stream), disabled: loading }, t('log.refresh')),
            h('button', { key: 'close', type: 'button', className: 'ath-btn ath-btn-primary', onClick: onClose }, t('log.close')),
          ],
        },
        h(
          'div',
          { className: 'ath-detail', style: { gap: 10 } },
          h(
            'div',
            { className: 'ath-chips' },
            h(
              'button',
              { type: 'button', className: 'ath-chip', 'data-active': stream === 'out' ? 'true' : 'false', onClick: () => setStream('out') },
              t('experiments.stdout'),
            ),
            h(
              'button',
              { type: 'button', className: 'ath-chip', 'data-active': stream === 'err' ? 'true' : 'false', onClick: () => setStream('err') },
              t('experiments.stderr'),
            ),
            h('span', { className: 'ath-hint ath-mono' }, node.path),
          ),
          loading
            ? h('div', { className: 'ath-loading' }, h('i', { className: 'ath-spinner' }), t('common.loading'))
            : failed
              ? h('div', { className: 'ath-error' }, failed)
              : h('pre', { className: 'ath-log-pre' }, text || t('experiments.logEmpty')),
        ),
      );
    }

    function OutputModal({ t, runId, node, port, onClose }) {
      const [view, setView] = useState(null);
      const [currentPath, setCurrentPath] = useState('');
      const [loading, setLoading] = useState(true);
      const [failed, setFailed] = useState('');
      // 连续点击目录 / 文件时只认最后一次请求，避免旧响应覆盖新内容。
      const requestRef = useRef(0);

      const load = useCallback(
        async (filePath = '') => {
          const requestId = (requestRef.current += 1);
          setLoading(true);
          setFailed('');
          try {
            const query = new URLSearchParams({
              run: runId,
              node: node.path,
              port,
            });
            if (filePath) query.set('file', filePath);
            const response = await fetch(`${API}/experiments/artifact?${query.toString()}`, {
              cache: 'no-store',
              credentials: 'same-origin',
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || payload.ok === false) {
              throw new Error(payload.error || `HTTP ${response.status}`);
            }
            if (requestRef.current !== requestId) return;
            setView(payload);
            setCurrentPath(filePath);
          } catch (error) {
            if (requestRef.current !== requestId) return;
            setFailed(String(error && error.message ? error.message : error));
          } finally {
            if (requestRef.current === requestId) setLoading(false);
          }
        },
        [runId, node.path, port],
      );

      useEffect(() => {
        void load('');
      }, [load]);

      const copy = async () => {
        if (!view || typeof view.content !== 'string') return;
        try {
          await navigator.clipboard.writeText(view.content);
        } catch {
          // 剪贴板不可用时静默失败。
        }
      };

      const download = () => {
        const query = new URLSearchParams({ run: runId, node: node.path, port });
        if (currentPath) query.set('file', currentPath);
        const anchor = document.createElement('a');
        anchor.href = `${API}/experiments/artifact/download?${query.toString()}`;
        anchor.download = '';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };

      const parentPath = currentPath.includes('/')
        ? currentPath.slice(0, currentPath.lastIndexOf('/'))
        : '';

      return h(
        Modal,
        {
          t,
          wide: true,
          title: `${t('runs.outputTitle')} · ${node.label || node.path} · ${port}`,
          onClose,
          footer: [
            view && typeof view.content === 'string' && !view.binary
              ? h('button', { key: 'copy', type: 'button', className: 'ath-btn ath-btn-ghost', onClick: () => void copy() }, t('log.copy'))
              : null,
            h('button', { key: 'download', type: 'button', className: 'ath-btn ath-btn-ghost', onClick: download }, t('runs.downloadOutput')),
            h('button', { key: 'close', type: 'button', className: 'ath-btn ath-btn-primary', onClick: onClose }, t('log.close')),
          ],
        },
        h(
          'div',
          { className: 'ath-detail', style: { gap: 10 } },
          h(
            'div',
            { className: 'ath-chips' },
            h('span', { className: 'ath-badge', 'data-kind': 'dataset' }, port),
            h('span', { className: 'ath-hint ath-mono' }, node.path),
            view && view.path ? h('span', { className: 'ath-hint ath-mono' }, view.path) : null,
            currentPath
              ? h(
                  'button',
                  {
                    type: 'button',
                    className: 'ath-btn ath-btn-ghost',
                    onClick: () => void load(parentPath),
                  },
                  t('runs.outputUp'),
                )
              : null,
          ),
          loading
            ? h('div', { className: 'ath-loading' }, h('i', { className: 'ath-spinner' }), t('common.loading'))
            : failed
              ? h('div', { className: 'ath-error' }, failed)
              : view && view.kind === 'directory'
                ? h(
                    'div',
                    { className: 'ath-artifact-list' },
                    view.entries.length
                      ? view.entries.map((entry) =>
                          h(
                            'button',
                            {
                              key: entry.path,
                              type: 'button',
                              className: 'ath-artifact-entry',
                              onClick: () => void load(entry.path),
                            },
                            h('span', { className: 'ath-artifact-kind' }, entry.kind === 'directory' ? '📁' : '📄'),
                            h('span', { className: 'ath-artifact-name' }, entry.name),
                            entry.kind === 'file' ? h('span', { className: 'ath-hint' }, `${entry.size} B`) : null,
                          ),
                        )
                      : h('div', { className: 'ath-hint' }, t('runs.outputEmpty')),
                  )
                : view && view.kind === 'file'
                  ? h(
                      'div',
                      null,
                      view.binary
                        ? h('div', { className: 'ath-hint' }, t('runs.outputBinary'))
                        : h('pre', { className: 'ath-log-pre' }, view.content || ''),
                      view.truncated ? h('div', { className: 'ath-hint' }, t('runs.outputTruncated')) : null,
                    )
                  : h('pre', { className: 'ath-log-pre' }, (view && view.content) || t('runs.outputEmpty')),
        ),
      );
    }

    function SubmitDialog({ t, draftGraph, executors, onClose, onSubmit, busy }) {
      const [name, setName] = useState('');
      const [concurrency, setConcurrency] = useState(3);
      const nodes = (draftGraph && draftGraph.nodes) || [];
      const edges = (draftGraph && draftGraph.edges) || [];
      const draftName = String((draftGraph && draftGraph.name) || '').trim() || t('graphEditor.new');
      const layerCount = (localLayers({ nodes, edges }) || []).length;
      const canSubmit = Boolean(String((draftGraph && draftGraph.name) || '').trim() && nodes.length);
      // 与宿主的上限保持一致，避免静默被服务器改成别的并发数。
      const safeConcurrency = Math.min(8, Math.max(1, Math.round(Number(concurrency) || 3)));
      return h(
        Modal,
        {
          t,
          title: t('experiments.submitDraftTitle'),
          onClose: busy ? () => {} : onClose,
          footer: [
            h(
              'button',
              { key: 'cancel', type: 'button', className: 'ath-btn', onClick: onClose, disabled: busy },
              t('action.cancel'),
            ),
            h(
              'button',
              {
                key: 'submit',
                type: 'button',
                className: 'ath-btn ath-btn-primary',
                disabled: busy || !canSubmit,
                onClick: () => onSubmit({ graph: draftGraph, name, concurrency: safeConcurrency }),
              },
              busy ? t('experiments.submitting') : t('experiments.submit'),
            ),
          ],
        },
        h(
          'div',
          null,
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('experiments.graph')),
            h('div', { className: 'ath-input ath-mono' }, draftName),
            h('div', { className: 'ath-hint' }, t('experiments.draftSubmitHint')),
          ),
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('experiments.name')),
            h('input', {
              className: 'ath-input',
              type: 'text',
              value: name,
              placeholder: t('experiments.namePlaceholder'),
              maxLength: 120,
              onChange: (event) => setName(event.target.value),
            }),
          ),
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('experiments.concurrency')),
            h('input', {
              className: 'ath-input',
              type: 'number',
              min: 1,
              max: 8,
              value: concurrency,
              onChange: (event) => setConcurrency(Number(event.target.value) || 1),
            }),
          ),
          h(
            'div',
            { className: 'ath-card', style: { marginTop: 14 } },
            h('div', { className: 'ath-section-title' }, t('experiments.plan')),
            h(
              'div',
              { className: 'ath-stat-row' },
              h(
                'span',
                null,
                tr(t, 'experiments.planSummary', { nodes: nodes.length, layers: layerCount }),
              ),
              h(
                'span',
                null,
                `${t('experiments.executor')} ${(executors || [])
                  .filter((executor) => executor.available)
                  .map((executor) => executorLabel(t, executor.id))
                  .join(', ')}`,
              ),
            ),
          ),
        ),
      );
    }

    function NewModuleDialog({ t, busy, error, onClose, onCreate }) {
      const [kind, setKind] = useState('command');
      const [name, setName] = useState('');
      const [description, setDescription] = useState('');
      const [command, setCommand] = useState('');
      const [datasetMode, setDatasetMode] = useState('edit');
      const [datasetText, setDatasetText] = useState('');
      const [datasetFile, setDatasetFile] = useState(null);
      const [datasetFormat, setDatasetFormat] = useState('jsonl');
      const [datasetOutputName, setDatasetOutputName] = useState('output');
      const [datasetOutputType, setDatasetOutputType] = useState('json');
      const [inputRows, setInputRows] = useState([]);
      const [outputRows, setOutputRows] = useState([]);
      const [paramRows, setParamRows] = useState([]);
      const [asset, setAsset] = useState(null);
      const [formError, setFormError] = useState('');
      const fileInputRef = useRef(null);
      const dirInputRef = useRef(null);
      const datasetFileInputRef = useRef(null);

      useEffect(() => {
        const input = dirInputRef.current;
        if (input) {
          input.webkitdirectory = true;
          input.setAttribute('webkitdirectory', '');
        }
      }, []);

      const handleAssetFiles = async (fileList, assetKind) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        setFormError('');
        try {
          const totalSize = files.reduce((sum, file) => sum + file.size, 0);
          if (totalSize > 12 * 1024 * 1024) throw new Error(t('modules.assetTooLarge'));
          const first = files[0];
          const rootName =
            assetKind === 'directory'
              ? (first.webkitRelativePath || '').split('/')[0] || first.name
              : first.name;
          const payloadFiles = [];
          for (const file of files) {
            const parts = (file.webkitRelativePath || file.name).split('/');
            const relative =
              assetKind === 'directory' && parts.length > 1 ? parts.slice(1).join('/') : file.name;
            payloadFiles.push({ path: relative, data: await readFileAsBase64(file) });
          }
          setAsset({ kind: assetKind, name: rootName, files: payloadFiles, count: files.length });
        } catch (uploadError) {
          setFormError(uploadError && uploadError.message ? uploadError.message : String(uploadError));
        } finally {
          // 清空选择，失败或取消后重新选同一个文件也能再次触发 change。
          if (fileInputRef.current) fileInputRef.current.value = '';
          if (dirInputRef.current) dirInputRef.current.value = '';
        }
      };

      const validateDatasetText = (format, text) => {
        const value = String(text || '');
        if (!value.trim()) throw new Error(t('newModule.validationDatasetContent'));
        if (format === 'jsonl') {
          const lines = value.split(/\r?\n/);
          lines.forEach((line, index) => {
            if (!line.trim()) return;
            try {
              JSON.parse(line);
            } catch {
              throw new Error(tr(t, 'newModule.invalidJsonl', { line: index + 1 }));
            }
          });
        }
      };

      const handleDatasetFile = async (fileList) => {
        const file = fileList && fileList[0];
        if (!file) return;
        setFormError('');
        try {
          const ext = (file.name.split('.').pop() || '').toLowerCase();
          if (!['jsonl', 'csv'].includes(ext)) throw new Error(t('newModule.datasetFileType'));
          if (file.size > 12 * 1024 * 1024) throw new Error(t('modules.assetTooLarge'));
          validateDatasetText(ext, await file.text());
          const data = await readFileAsBase64(file);
          setDatasetFile({ name: file.name, format: ext, data, size: file.size });
          setDatasetFormat(ext);
          setDatasetMode('file');
        } catch (fileError) {
          setFormError(fileError && fileError.message ? fileError.message : String(fileError));
          setDatasetFile(null);
        } finally {
          if (datasetFileInputRef.current) datasetFileInputRef.current.value = '';
        }
      };

      const addConfigRow = (setter) => setter((rows) => [...rows, { name: '', type: 'string' }]);
      const updateConfigRow = (setter, index, patchValue) =>
        setter((rows) => rows.map((row, position) => (position === index ? { ...row, ...patchValue } : row)));
      const removeConfigRow = (setter, index) =>
        setter((rows) => rows.filter((_, position) => position !== index));

      const submit = async () => {
        setFormError('');
        if (!name.trim()) {
          setFormError(t('newModule.validationName'));
          return;
        }
        if (kind === 'command' && !asset) {
          setFormError(t('newModule.validationAsset'));
          return;
        }

        const inputs = [];
        const inputTypes = {};
        const outputs = [];
        const outputTypes = {};
        const params = {};
        const paramTypes = {};
        const seen = new Set();
        if (kind === 'command') {
          for (const [category, rows] of [
            ['input', inputRows],
            ['output', outputRows],
            ['param', paramRows],
          ]) {
            for (const row of rows) {
              const key = String(row.name || '').trim();
              if (!key) {
                setFormError(t('newModule.validationConfigName'));
                return;
              }
              if (seen.has(key)) {
                setFormError(tr(t, 'newModule.validationDuplicateName', { name: key }));
                return;
              }
              seen.add(key);
              if (category === 'input') {
                inputs.push(key);
                inputTypes[key] = row.type || 'string';
              } else if (category === 'output') {
                outputs.push(key);
                outputTypes[key] = row.type || 'string';
              } else {
                params[key] = '';
                paramTypes[key] = row.type || 'string';
              }
            }
          }
        }

        let datasetAsset = null;
        let datasetUriValue = '';
        let datasetFormatValue = '';
        const datasetOutput = datasetOutputName.trim();
        if (kind === 'dataset' && !datasetOutput) {
          setFormError(t('newModule.validationOutputName'));
          return;
        }
        if (kind === 'dataset') {
          try {
            if (datasetMode === 'edit') {
              const format = datasetFormat === 'csv' ? 'csv' : 'jsonl';
              validateDatasetText(format, datasetText);
              const fileName = `dataset.${format}`;
              const data = await readFileAsBase64(
                new File([datasetText], fileName, { type: 'text/plain' }),
              );
              datasetUriValue = fileName;
              datasetFormatValue = format;
              datasetAsset = { kind: 'file', name: fileName, files: [{ path: fileName, data }] };
            } else {
              if (!datasetFile) {
                setFormError(t('newModule.validationDatasetFile'));
                return;
              }
              datasetUriValue = datasetFile.name;
              datasetFormatValue = datasetFile.format;
              datasetAsset = {
                kind: 'file',
                name: datasetFile.name,
                files: [{ path: datasetFile.name, data: datasetFile.data }],
              };
            }
          } catch (datasetError) {
            setFormError(
              datasetError && datasetError.message ? datasetError.message : String(datasetError),
            );
            return;
          }
        }

        onCreate({
          kind,
          name: name.trim(),
          description: description.trim(),
          command: command.trim(),
          datasetUri: datasetUriValue,
          datasetFormat: datasetFormatValue,
          asset: kind === 'command' ? asset : datasetAsset,
          inputs,
          inputTypes,
          outputs: kind === 'command' ? outputs : [datasetOutput],
          outputTypes:
            kind === 'command' ? outputTypes : { [datasetOutput]: datasetOutputType || 'json' },
          params,
          paramTypes,
        });
      };

      const renderConfigCard = (title, rows, setter, paramOnly = false, wide = false) =>
        h(
          'div',
          { className: `ath-card ath-resource-config${wide ? ' ath-resource-config-wide' : ''}` },
          h(
            'div',
            { className: 'ath-resource-config-head' },
            h('h4', { className: 'ath-section-title' }, title),
            h('span', { className: 'ath-hint' }, String(rows.length)),
            h(
              'button',
              {
                type: 'button',
                className: 'ath-icon-btn',
                title: t('action.add'),
                'aria-label': t('action.add'),
                onClick: () => addConfigRow(setter),
              },
              '+',
            ),
          ),
          rows.length
            ? rows.map((row, index) =>
                h(
                  'div',
                  { className: 'ath-resource-config-row', key: index },
                  h('input', {
                    className: 'ath-input ath-mono',
                    type: 'text',
                    value: row.name,
                    maxLength: 40,
                    placeholder: t('newModule.configName'),
                    spellCheck: false,
                    onChange: (event) => updateConfigRow(setter, index, { name: event.target.value }),
                  }),
                  h(TypeSelect, {
                    t,
                    value: row.type,
                    paramOnly,
                    onChange: (type) => updateConfigRow(setter, index, { type }),
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-icon-btn',
                      title: t('action.remove'),
                      'aria-label': t('action.remove'),
                      onClick: () => removeConfigRow(setter, index),
                    },
                    '−',
                  ),
                ),
              )
            : h('div', { className: 'ath-hint' }, t('newModule.configEmpty')),
        );

      const shownError = formError || error;
      return h(
        Modal,
        {
          t,
          title: t('newModule.title'),
          className: 'ath-resource-modal',
          onClose: busy ? () => {} : onClose,
          footer: [
            h(
              'button',
              {
                key: 'cancel',
                type: 'button',
                className: 'ath-btn',
                disabled: busy,
                onClick: onClose,
              },
              t('action.cancel'),
            ),
            h(
              'button',
              {
                key: 'create',
                type: 'button',
                className: 'ath-btn ath-btn-primary',
                disabled: busy,
                onClick: submit,
              },
              busy ? t('newModule.creating') : t('newModule.create'),
            ),
          ],
        },
        h(
          'div',
          { className: 'ath-detail', style: { gap: 12 } },
          h('div', { className: 'ath-hint' }, t('newModule.subtitle')),
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('newModule.type')),
            h(
              'div',
              { className: 'ath-chips', role: 'radiogroup', 'aria-label': t('newModule.type') },
              [
                { value: 'command', label: t('newModule.typeModule') },
                { value: 'dataset', label: t('newModule.typeDataset') },
              ].map((option) =>
                h(
                  'label',
                  {
                    key: option.value,
                    className: 'ath-chip ath-chip-radio',
                    'data-active': kind === option.value ? 'true' : 'false',
                  },
                  h('input', {
                    className: 'ath-radio-input',
                    type: 'radio',
                    name: 'new-resource-kind',
                    value: option.value,
                    checked: kind === option.value,
                    onChange: () => setKind(option.value),
                  }),
                  h('span', null, option.label),
                ),
              ),
            ),
            h(
              'div',
              { className: 'ath-hint' },
              kind === 'command' ? t('newModule.commandDesc') : t('newModule.datasetDesc'),
            ),
          ),
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('newModule.name')),
            h('input', {
              className: 'ath-input',
              type: 'text',
              value: name,
              placeholder: t('newModule.namePlaceholder'),
              onChange: (event) => setName(event.target.value),
            }),
          ),
          h(
            'div',
            { className: 'ath-field' },
            h('label', { className: 'ath-label' }, t('newModule.description')),
            h('input', {
              className: 'ath-input',
              type: 'text',
              value: description,
              placeholder: t('newModule.descriptionPlaceholder'),
              onChange: (event) => setDescription(event.target.value),
            }),
          ),
          kind === 'command'
            ? [
                h(
                  'div',
                  { key: 'asset', className: 'ath-field' },
                  h('label', { className: 'ath-label' }, t('newModule.asset')),
                  h(
                    'div',
                    { className: 'ath-actions' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'ath-btn ath-btn-ghost',
                        onClick: () => fileInputRef.current && fileInputRef.current.click(),
                      },
                      t('newModule.chooseFile'),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'ath-btn ath-btn-ghost',
                        onClick: () => dirInputRef.current && dirInputRef.current.click(),
                      },
                      t('newModule.chooseDirectory'),
                    ),
                    h('input', {
                      ref: fileInputRef,
                      type: 'file',
                      style: { display: 'none' },
                      onChange: (event) => void handleAssetFiles(event.target.files, 'file'),
                    }),
                    h('input', {
                      ref: dirInputRef,
                      type: 'file',
                      multiple: true,
                      style: { display: 'none' },
                      onChange: (event) => void handleAssetFiles(event.target.files, 'directory'),
                    }),
                  ),
                  asset
                    ? h(
                        'div',
                        { className: 'ath-asset-chip' },
                        h(
                          'span',
                          { className: 'ath-badge' },
                          asset.kind === 'directory'
                            ? t('modules.assetKind.directory')
                            : t('modules.assetKind.file'),
                        ),
                        h('span', { className: 'ath-mono' }, asset.name),
                      )
                    : null,
                  h('div', { className: 'ath-hint' }, t('newModule.assetHint')),
                ),
                h(
                  'div',
                  { key: 'config', className: 'ath-resource-config-grid' },
                  renderConfigCard(t('modules.inputs'), inputRows, setInputRows),
                  renderConfigCard(t('modules.outputs'), outputRows, setOutputRows),
                  renderConfigCard(t('common.params'), paramRows, setParamRows, true, true),
                ),
                h(
                  'div',
                  { key: 'command', className: 'ath-field' },
                  h('label', { className: 'ath-label' }, t('newModule.command')),
                  h('input', {
                    className: 'ath-input ath-mono',
                    type: 'text',
                    value: command,
                    placeholder: t('newModule.commandPlaceholder'),
                    onChange: (event) => setCommand(event.target.value),
                  }),
                  h('div', { className: 'ath-hint' }, t('newModule.commandHint')),
                ),
              ]
            : [
                h(
                  'div',
                  { key: 'source', className: 'ath-field' },
                  h('label', { className: 'ath-label' }, t('newModule.datasetSource')),
                  h(
                    'div',
                    { className: 'ath-chips', role: 'radiogroup', 'aria-label': t('newModule.datasetSource') },
                    [
                      { value: 'edit', label: t('newModule.datasetEdit') },
                      { value: 'file', label: t('newModule.datasetImport') },
                    ].map((option) =>
                      h(
                        'label',
                        {
                          key: option.value,
                          className: 'ath-chip ath-chip-radio',
                          'data-active': datasetMode === option.value ? 'true' : 'false',
                        },
                        h('input', {
                          className: 'ath-radio-input',
                          type: 'radio',
                          name: 'new-dataset-source',
                          value: option.value,
                          checked: datasetMode === option.value,
                          onChange: () => setDatasetMode(option.value),
                        }),
                        h('span', null, option.label),
                      ),
                    ),
                  ),
                ),
                h(
                  'div',
                  { key: 'format', className: 'ath-field' },
                  h('label', { className: 'ath-label' }, t('newModule.datasetFormat')),
                  h(
                    'select',
                    {
                      className: 'ath-select',
                      value: datasetFormat,
                      disabled: datasetMode === 'file',
                      onChange: (event) => setDatasetFormat(event.target.value),
                    },
                    h('option', { value: 'jsonl' }, 'JSONL'),
                    h('option', { value: 'csv' }, 'CSV'),
                  ),
                  h('div', { className: 'ath-hint' }, t('newModule.datasetFormatHint')),
                ),
                datasetMode === 'edit'
                  ? h(
                      'div',
                      { key: 'text', className: 'ath-field' },
                      h('label', { className: 'ath-label' }, t('newModule.datasetText')),
                      h('textarea', {
                        className: 'ath-textarea ath-mono',
                        rows: 7,
                        value: datasetText,
                        placeholder: t('newModule.datasetTextPlaceholder'),
                        spellCheck: false,
                        onChange: (event) => setDatasetText(event.target.value),
                      }),
                    )
                  : h(
                      'div',
                      { key: 'file', className: 'ath-field' },
                      h('label', { className: 'ath-label' }, t('newModule.datasetFile')),
                      h(
                        'div',
                        { className: 'ath-actions' },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'ath-btn ath-btn-ghost',
                            onClick: () =>
                              datasetFileInputRef.current && datasetFileInputRef.current.click(),
                          },
                          t('newModule.chooseDatasetFile'),
                        ),
                        h('input', {
                          ref: datasetFileInputRef,
                          type: 'file',
                          accept: '.jsonl,.csv,application/json,text/csv',
                          style: { display: 'none' },
                          onChange: (event) => void handleDatasetFile(event.target.files),
                        }),
                      ),
                      datasetFile
                        ? h(
                            'div',
                            { className: 'ath-asset-chip' },
                            h('span', { className: 'ath-badge' }, datasetFile.format.toUpperCase()),
                            h('span', { className: 'ath-mono' }, datasetFile.name),
                          )
                        : null,
                      h('div', { className: 'ath-hint' }, t('newModule.datasetFileHint')),
                    ),
                h(
                  'div',
                  { key: 'output', className: 'ath-card ath-resource-config ath-resource-config-wide' },
                  h(
                    'div',
                    { className: 'ath-resource-config-head' },
                    h('h4', { className: 'ath-section-title' }, t('modules.outputs')),
                    h('span', { className: 'ath-hint' }, t('newModule.datasetOutputHint')),
                  ),
                  h(
                    'div',
                    { className: 'ath-resource-config-row' },
                    h('input', {
                      className: 'ath-input ath-mono',
                      type: 'text',
                      value: datasetOutputName,
                      maxLength: 40,
                      onChange: (event) => setDatasetOutputName(event.target.value),
                    }),
                    h(TypeSelect, {
                      t,
                      value: datasetOutputType,
                      onChange: setDatasetOutputType,
                    }),
                  ),
                ),
              ],
          h('div', { className: 'ath-hint' }, t('newModule.stepHint')),
          shownError ? h('div', { className: 'ath-error' }, shownError) : null,
        ),
      );
    }

    function ExperimentsView({
      t,
      data,
      runId,
      runDetail,
      filter,
      setFilter,
      onOpenRun,
      onCancelRun,
      onCopyRun,
      onRerun,
      onDeleteRun,
      onOpenFolder,
      onOpenLog,
      onViewOutput,
    }) {
      const [query, setQuery] = useState('');
      const keyword = query.trim().toLowerCase();
      const runs = (data.experiments || []).filter((run) => {
        const state = instanceStatus(run);
        if (filter === 'running' && state !== 'running') return false;
        if (filter === 'failed' && state !== 'failed') return false;
        if (filter === 'finished' && state === 'running') return false;
        if (!keyword) return true;
        const nodeText = (run.nodes || [])
          .flatMap((node) => [node.label, node.moduleName, node.path])
          .filter(Boolean)
          .join(' ');
        return [run.name, run.id, run.graphName, run.graphId, run.message, statusText(t, state), nodeText]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(keyword);
      });
      const current = runDetail;
      const currentStatus = current ? instanceStatus(current) : 'pending';

      return h(
        'div',
        { className: 'ath-page ath-page-runs' },
        h(
          'div',
          { className: 'ath-page-head' },
          h(
            'div',
            null,
            h('h2', { className: 'ath-page-title' }, t('experiments.title')),
            h('p', { className: 'ath-page-sub' }, t('experiments.subtitle')),
          ),
        ),
        h(
          'div',
          { className: 'ath-split' },
          h(
            'div',
            null,
            h('input', {
              className: 'ath-input',
              type: 'search',
              value: query,
              placeholder: t('experiments.searchPlaceholder'),
              style: { marginBottom: 8 },
              onChange: (event) => setQuery(event.target.value),
            }),
            h(
              'div',
              { className: 'ath-chips', style: { marginBottom: 8 } },
              ['all', 'running', 'finished', 'failed'].map((key) =>
                h(
                  'button',
                  {
                    key,
                    type: 'button',
                    className: 'ath-chip',
                    'data-active': filter === key ? 'true' : 'false',
                    onClick: () => setFilter(key),
                  },
                  t(`experiments.filter.${key}`),
                ),
              ),
            ),
            (data.experiments || []).length === 0
              ? h(EmptyState, { title: t('experiments.empty') })
              : h(
                  'div',
                  { className: 'ath-run-list' },
                  runs.length === 0
                    ? h('div', { className: 'ath-hint', style: { padding: '14px' } }, t('experiments.emptyResult'))
                    : runs.map((run) => {
                        const state = instanceStatus(run);
                        return h(
                          'button',
                          {
                            key: run.id,
                            type: 'button',
                            className: 'ath-run-item',
                            'data-active': run.id === runId ? 'true' : 'false',
                            onClick: () => onOpenRun(run.id),
                          },
                          h(
                            'div',
                            { className: 'ath-run-title' },
                            h('span', null, run.name),
                            h('span', { className: 'ath-status', 'data-status': state, style: { marginLeft: 'auto' } }, statusText(t, state)),
                          ),
                          h(
                            'div',
                            { className: 'ath-run-meta' },
                            h('span', null, run.graphName),
                            h('span', null, '·'),
                            h('span', null, tr(t, 'experiments.progress', { done: run.counts.done, total: run.counts.total })),
                            h('span', null, '·'),
                            h('span', null, formatDateTime(run.createdAt)),
                          ),
                          h(
                            'div',
                            { className: 'ath-progress', 'data-status': state },
                            h('i', {
                              style: { width: `${run.counts.total ? Math.round((run.counts.done / run.counts.total) * 100) : 0}%` },
                            }),
                          ),
                        );
                      }),
                ),
          ),
          current
            ? h(
                'div',
                { className: 'ath-detail ath-run-detail' },
                h(
                  'div',
                  { className: 'ath-card' },
                  h(
                    'div',
                    { className: 'ath-detail-head' },
                    h(
                      'div',
                      { style: { minWidth: 0 } },
                      h('h3', { className: 'ath-detail-title' }, current.name),
                      h(
                        'div',
                        { className: 'ath-detail-meta' },
                        h('span', { className: 'ath-status', 'data-status': currentStatus }, statusText(t, currentStatus)),
                        h('span', null, current.graphName),
                        h('code', { className: 'ath-mono', title: current.id }, `id=${current.id}`),
                        h('span', null, `${t('experiments.startedAt')} ${formatDateTime(current.startedAt)}`),
                        h('span', null, `${t('experiments.endedAt')} ${formatDateTime(current.endedAt)}`),
                        h('span', null, `${t('experiments.concurrency')} ${current.concurrency}`),
                        h('span', null, `${t('experiments.executor')} ${executorLabel(t, current.executor)}`),
                      ),
                      current.message ? h('div', { className: 'ath-hint', style: { marginTop: 4 } }, current.message) : null,
                    ),
                    h(
                      'div',
                      { className: 'ath-detail-actions' },
                      current.status === 'running'
                        ? h('button', { type: 'button', className: 'ath-btn ath-btn-danger', onClick: () => onCancelRun(current) }, t('experiments.cancel'))
                        : null,
                      h('button', { type: 'button', className: 'ath-btn', onClick: () => onCopyRun(current) }, t('experiments.copy')),
                      h('button', { type: 'button', className: 'ath-btn', onClick: () => onRerun(current) }, t('experiments.rerun')),
                      h('button', { type: 'button', className: 'ath-btn', onClick: () => onOpenFolder(current) }, t('experiments.openDir')),
                      current.status !== 'running'
                        ? h('button', { type: 'button', className: 'ath-btn ath-btn-ghost ath-btn-danger', onClick: () => onDeleteRun(current) }, t('experiments.delete'))
                        : null,
                    ),
                  ),
                  h(
                    'div',
                    { className: 'ath-stat-row', style: { marginTop: 12 } },
                    h('span', null, `${t('common.nodes')} `, h('b', null, `${current.counts.done}/${current.counts.total}`)),
                    h('span', null, `${t('status.succeeded')} `, h('b', null, current.counts.succeeded)),
                    h('span', null, `${t('status.failed')} `, h('b', null, current.counts.failed)),
                    h('span', null, `${t('status.running')} `, h('b', null, current.counts.running)),
                    h('span', null, `${t('status.pending')} `, h('b', null, current.counts.pending)),
                  ),
                  h(
                    'div',
                    { className: 'ath-progress', 'data-status': currentStatus, style: { marginTop: 8 } },
                    h('i', {
                      style: { width: `${current.counts.total ? Math.round((current.counts.done / current.counts.total) * 100) : 0}%` },
                    }),
                  ),
                ),
                h(RunDag, {
                  t,
                  experiment: current,
                  onOpenLog: (id, node) => onOpenLog(id, node),
                  onViewOutput: (id, node, port) => onViewOutput(id, node, port),
                }),
              )
            : h(EmptyState, { title: t('experiments.select') }),
        ),
      );
    }

    // ---------------------------------------------------------- 图列表

// ---- client/src/55-graphs.js ----
    function GraphsView({ t, data, onNew, onDemo, demoSaving, onEdit, onCopy, onDelete }) {
      const [menu, setMenu] = useState(null);
      const showMenu = (graph, x, y) => {
        setMenu({
          graph,
          x: Math.min(Math.max(12, x), Math.max(12, window.innerWidth - 240)),
          y: Math.min(Math.max(12, y), Math.max(12, window.innerHeight - 140)),
        });
      };
      const openMenu = (event, graph) => {
        event.preventDefault();
        event.stopPropagation();
        showMenu(graph, event.clientX, event.clientY);
      };
      return h(
        'div',
        { className: 'ath-page' },
        h(
          'div',
          { className: 'ath-page-head' },
          h(
            'div',
            null,
            h('h2', { className: 'ath-page-title' }, t('graphs.title')),
            h('p', { className: 'ath-page-sub' }, t('graphs.subtitle')),
          ),
          h(
            'div',
            { className: 'ath-actions' },
            h('button', { type: 'button', className: 'ath-btn ath-btn-primary', onClick: onNew }, t('graphs.new')),
            h(
              'button',
              { type: 'button', className: 'ath-btn ath-btn-ghost', disabled: demoSaving, onClick: onDemo },
              demoSaving ? t('graphs.demoCreating') : t('graphs.demo'),
            ),
          ),
        ),
        (data.graphs || []).length === 0
          ? h(EmptyState, { title: t('graphs.empty') })
          : h(
              'div',
              { className: 'ath-card-grid' },
              data.graphs.map((graph) =>
                h(
                  'button',
                  {
                    type: 'button',
                    key: graph.id,
                    className: 'ath-module-card ath-graph-card',
                    title: t('graphs.open'),
                    onClick: () => onEdit(graph.id),
                    onContextMenu: (event) => openMenu(event, graph),
                    onKeyDown: (event) => {
                      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                      event.preventDefault();
                      const rect = event.currentTarget.getBoundingClientRect();
                      showMenu(graph, rect.left + 28, rect.top + 30);
                    },
                  },
                  h(
                    'div',
                    { className: 'ath-module-head' },
                    h('span', { className: 'ath-module-name' }, graph.name),
                  ),
                  h('div', { className: 'ath-graph-id ath-mono' }, graph.id),
                ),
              ),
            ),
        menu
          ? h(ContextMenu, {
              menu: {
                x: menu.x,
                y: menu.y,
                items: [
                  {
                    key: 'edit',
                    label: t('graphEditor.edit'),
                    onSelect: () => onEdit(menu.graph.id),
                  },
                  {
                    key: 'copy',
                    label: t('graphs.copyId'),
                    onSelect: () => onCopy(menu.graph),
                  },
                  {
                    key: 'delete',
                    label: t('graphs.deleteExperiment'),
                    danger: true,
                    onSelect: () => onDelete(menu.graph),
                  },
                ],
              },
              onClose: () => setMenu(null),
            })
          : null,
      );
    }

// ---- client/src/60-canvas.js ----
    // ---------------------------------------------------------- 实验画布

    const NODE_WIDTH = 200;
    const NODE_HEADER = 38;
    const PORT_ROW = 22;
    const NODE_BOTTOM = 10;
    const VERTICAL_HEIGHT = 94;
    const CANVAS_ZOOM_MIN = 0.3;
    const CANVAS_ZOOM_MAX = 2.4;

    function modulePorts(module) {
      return {
        inputs: Array.isArray(module && module.inputs) ? module.inputs : [],
        outputs: Array.isArray(module && module.outputs) ? module.outputs : [],
      };
    }

    function nodeSizeFor(module, direction, node) {
      const ports = modulePorts(module);
      let width = NODE_WIDTH;
      let height;
      if (direction === 'vertical') {
        const columns = Math.max(1, ports.inputs.length, ports.outputs.length);
        width = Math.min(360, Math.max(NODE_WIDTH, 56 + columns * 64));
        height = VERTICAL_HEIGHT;
      } else {
        const rows = Math.max(1, ports.inputs.length, ports.outputs.length);
        height = NODE_HEADER + rows * PORT_ROW + NODE_BOTTOM + 2;
      }
      const customWidth = node && Number(node.width) > 0 ? Number(node.width) : 0;
      const customHeight = node && Number(node.height) > 0 ? Number(node.height) : 0;
      return {
        width: Math.min(2400, Math.max(160, customWidth || width)),
        height: Math.min(2400, Math.max(80, customHeight || height)),
      };
    }

    function nodeInfoPairs(module, node) {
      const params = { ...((module && module.params) || {}), ...((node && node.params) || {}) };
      return Object.entries(params).map(([key, value]) => [
        key,
        String(value == null ? '' : value).replace(/\s+/g, ' '),
      ]);
    }

    function NodeInfo({ node, module, rows, direction, height }) {
      const pairs = nodeInfoPairs(module, node);
      const lineHeight = 11;
      const infoTop = direction === 'vertical' ? 53 : NODE_HEADER + rows * PORT_ROW + 2;
      const available = height - infoTop - (direction === 'vertical' ? 14 : 4);
      const lines = [];
      if (available >= lineHeight) lines.push({ key: 'id', text: `id=${node.moduleId}` });
      const slots = Math.max(0, Math.floor((available - lineHeight) / lineHeight));
      for (const [key, value] of pairs.slice(0, slots)) lines.push({ key: `param-${key}`, text: `${key}=${value}` });
      if (!lines.length) return null;
      return h(
        'div',
        {
          className: 'ath-node-info',
          style: {
            top: infoTop,
            left: direction === 'vertical' ? 8 : 10,
            right: direction === 'vertical' ? 8 : 10,
            height: lines.length * lineHeight,
          },
          title: [`id=${node.moduleId}`, ...pairs.map(([key, value]) => `${key}=${value}`)].join('\n'),
        },
        lines.map((line) =>
          h(
            'div',
            {
              key: line.key,
              className: `ath-node-kv ath-mono${line.key === 'id' ? ' ath-node-id' : ''}`,
              style: { height: lineHeight, lineHeight: `${lineHeight}px` },
            },
            line.text,
          ),
        ),
      );
    }

    function portTop(index) {
      return NODE_HEADER + index * PORT_ROW + PORT_ROW / 2;
    }

    function portX(index, count, width) {
      const total = Math.max(1, count);
      return ((index * 2 + 1) * width) / (2 * total);
    }

    function clampZoom(value) {
      return Math.min(CANVAS_ZOOM_MAX, Math.max(CANVAS_ZOOM_MIN, value));
    }

    function layoutNodes(graph, moduleById, direction, sizes) {
      const layers = localLayers(graph);
      const columns = layers || [graph.nodes.map((node) => node.id)];
      const positions = new Map();
      const gapAcross = direction === 'vertical' ? 28 : 92;
      const gapAlong = direction === 'vertical' ? 76 : 26;

      const buildItems = (ids) =>
        ids.map((id) => {
          const node = graph.nodes.find((item) => item.id === id);
          const size = sizes.get(id) || nodeSizeFor(node ? moduleById.get(node.moduleId) : null, direction);
          return { id, size };
        });

      if (direction === 'vertical') {
        let y = 0;
        let widest = 0;
        const rows = columns.map((ids) => {
          const items = buildItems(ids);
          const width =
            items.reduce((sum, item) => sum + item.size.width, 0) + gapAcross * Math.max(0, items.length - 1);
          const height = items.reduce((max, item) => Math.max(max, item.size.height), 0);
          const row = { items, width, y };
          widest = Math.max(widest, width);
          y += height + gapAlong;
          return row;
        });
        rows.forEach((row) => {
          let x = (widest - row.width) / 2;
          row.items.forEach((item) => {
            positions.set(item.id, { x, y: row.y });
            x += item.size.width + gapAcross;
          });
        });
        return positions;
      }

      let x = 0;
      let tallest = 0;
      const cols = columns.map((ids) => {
        const items = buildItems(ids);
        const height =
          items.reduce((sum, item) => sum + item.size.height, 0) + gapAlong * Math.max(0, items.length - 1);
        const width = items.reduce((max, item) => Math.max(max, item.size.width), 0);
        const col = { items, height, x };
        tallest = Math.max(tallest, height);
        x += width + gapAcross;
        return col;
      });
      cols.forEach((col) => {
        let y = (tallest - col.height) / 2;
        col.items.forEach((item) => {
          positions.set(item.id, { x: col.x, y });
          y += item.size.height + gapAlong;
        });
      });
      return positions;
    }

    function canvasBounds(graph, positions, moduleById, direction, sizes) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const node of graph.nodes) {
        const position = positions.get(node.id);
        if (!position) continue;
        const size = sizes.get(node.id) || nodeSizeFor(moduleById.get(node.moduleId), direction);
        minX = Math.min(minX, position.x);
        minY = Math.min(minY, position.y);
        maxX = Math.max(maxX, position.x + size.width);
        maxY = Math.max(maxY, position.y + size.height);
      }
      if (!Number.isFinite(minX)) return { minX: 0, minY: 0, width: 320, height: 200 };
      return { minX, minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
    }

    function edgeCurve(start, end, direction) {
      if (direction === 'vertical') {
        const dy = Math.max(36, Math.abs(end.y - start.y) * 0.5);
        const sign = end.y >= start.y ? 1 : -1;
        const c1 = { x: start.x, y: start.y + dy * sign };
        const c2 = { x: end.x, y: end.y - dy * sign };
        return {
          d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
          mid: {
            x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
            y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
          },
        };
      }
      const dx = Math.max(50, Math.abs(end.x - start.x) * 0.5);
      const sign = end.x >= start.x ? 1 : -1;
      const c1 = { x: start.x + dx * sign, y: start.y };
      const c2 = { x: end.x - dx * sign, y: end.y };
      return {
        d: `M ${start.x} ${start.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`,
        mid: {
          x: (start.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
          y: (start.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
        },
      };
    }

    /** 节点端口在画布坐标里的位置：上下布局在上下边缘，左右布局在左右边缘。 */
    function portPointIn(nodeById, modules, positions, sizes, direction, path, kind, portName) {
      const node = nodeById.get(path);
      const module = modules.get(path);
      const position = positions.get(path);
      const size = sizes.get(path);
      if (!node || !position || !size) return null;
      const ports = kind === 'input' ? modulePorts(module).inputs : modulePorts(module).outputs;
      let index = ports.indexOf(portName);
      if (index < 0) index = 0;
      if (direction === 'vertical') {
        return {
          x: position.x + portX(index, ports.length, size.width),
          y: position.y + (kind === 'input' ? 0 : size.height),
        };
      }
      return {
        x: position.x + (kind === 'input' ? 0 : size.width),
        y: position.y + portTop(index),
      };
    }

    /**
     * 画布连线几何：端口坐标与每条连线的贝塞尔路径。
     * nodeById / modules 用同一套键（实例画布用节点路径，实验画布用节点 id）。
     */
    function useCanvasEdges({ edges, nodeById, modules, positions, sizes, direction }) {
      const portPoint = useCallback(
        (path, kind, portName) => portPointIn(nodeById, modules, positions, sizes, direction, path, kind, portName),
        [nodeById, modules, positions, sizes, direction],
      );
      const geometry = useMemo(() => {
        const list = [];
        for (const edge of edges) {
          const fromNode = nodeById.get(edge.from);
          const toNode = nodeById.get(edge.to);
          if (!fromNode || !toNode) continue;
          const fromModule = modules.get(edge.from);
          const toModule = modules.get(edge.to);
          const fromPort = edge.fromPort || modulePorts(fromModule).outputs[0] || '';
          const toPort = edge.toPort || modulePorts(toModule).inputs[0] || '';
          const start = portPoint(edge.from, 'output', fromPort);
          const end = portPoint(edge.to, 'input', toPort);
          if (!start || !end) continue;
          const curve = edgeCurve(start, end, direction);
          list.push({ ...edge, start, end, d: curve.d, mid: curve.mid });
        }
        return list;
      }, [edges, nodeById, modules, positions, sizes, direction, portPoint]);
      return { portPoint, geometry };
    }

    /** 把整组节点放进视口的平移/缩放；视口还没有尺寸时返回 null。 */
    function fitViewToBounds(element, bounds, padding, maxZoom) {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const zoom = clampZoom(
        Math.min((rect.width - padding * 2) / bounds.width, (rect.height - padding * 2) / bounds.height, maxZoom),
      );
      return {
        zoom,
        x: (rect.width - bounds.width * zoom) / 2 - bounds.minX * zoom,
        y: (rect.height - bounds.height * zoom) / 2 - bounds.minY * zoom,
      };
    }

    /** 画布缩放：围绕视口中心的按钮缩放和滚轮缩放；实验画布与实例画布共用。 */
    function useCanvasZoom(canvasRef, setView) {
      const zoomBy = useCallback(
        (factor) => {
          setView((previous) => {
            const element = canvasRef.current;
            if (!element) return previous;
            const rect = element.getBoundingClientRect();
            const px = rect.width / 2;
            const py = rect.height / 2;
            const zoom = clampZoom(previous.zoom * factor);
            const worldX = (px - previous.x) / previous.zoom;
            const worldY = (py - previous.y) / previous.zoom;
            return { zoom, x: px - worldX * zoom, y: py - worldY * zoom };
          });
        },
        [canvasRef, setView],
      );
      const zoomTo = useCallback(
        (targetZoom) => {
          setView((previous) => {
            const element = canvasRef.current;
            if (!element) return previous;
            const rect = element.getBoundingClientRect();
            const px = rect.width / 2;
            const py = rect.height / 2;
            const zoom = clampZoom(targetZoom);
            const worldX = (px - previous.x) / previous.zoom;
            const worldY = (py - previous.y) / previous.zoom;
            return { zoom, x: px - worldX * zoom, y: py - worldY * zoom };
          });
        },
        [canvasRef, setView],
      );
      useEffect(() => {
        const element = canvasRef.current;
        if (!element) return undefined;
        const onWheel = (event) => {
          event.preventDefault();
          const rect = element.getBoundingClientRect();
          const px = event.clientX - rect.left;
          const py = event.clientY - rect.top;
          setView((previous) => {
            const zoom = clampZoom(previous.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12));
            const worldX = (px - previous.x) / previous.zoom;
            const worldY = (py - previous.y) / previous.zoom;
            return { zoom, x: px - worldX * zoom, y: py - worldY * zoom };
          });
        };
        element.addEventListener('wheel', onWheel, { passive: false });
        return () => element.removeEventListener('wheel', onWheel);
      }, [canvasRef, setView]);
      return { zoomBy, zoomTo };
    }

    const RUN_STATUS_GROUP = {
      succeeded: 'succeeded',
      running: 'running',
      failed: 'failed',
      pending: 'pending',
      skipped: 'pending',
      cancelled: 'pending',
    };

    function runStatusLabel(t, status) {
      if (status === 'succeeded' || status === 'running' || status === 'failed' || status === 'pending') {
        return t(`runStatus.${status}`);
      }
      return t(`status.${status}`);
    }

    function deriveRunEdges(nodes) {
      const byPath = new Map(nodes.map((node) => [node.path, node]));
      const edges = [];
      const outCounts = new Map();
      const inCounts = new Map();
      const seen = new Set();
      for (const node of nodes) {
        for (const depPath of node.deps || []) {
          const source = byPath.get(depPath);
          if (!source) continue;
          const outputs = source.outputs || [];
          const inputs = node.inputs || [];
          const outIndex = outCounts.get(depPath) || 0;
          const inIndex = inCounts.get(node.path) || 0;
          const fromPort = outputs.length ? outputs[outIndex % outputs.length] : '';
          const toPort = inputs.length ? inputs[inIndex % inputs.length] : '';
          const key = `${depPath}>${node.path}>${fromPort}>${toPort}`;
          if (seen.has(key)) continue;
          seen.add(key);
          outCounts.set(depPath, outIndex + 1);
          inCounts.set(node.path, inIndex + 1);
          edges.push({ id: `e-${edges.length + 1}`, from: depPath, to: node.path, fromPort, toPort });
        }
      }
      return edges;
    }

    function RunDag({ t, experiment, onOpenLog, onViewOutput }) {
      const nodes = experiment.nodes || [];
      const direction = experiment.layout === 'horizontal' ? 'horizontal' : 'vertical';
      const nodeByPath = useMemo(() => new Map(nodes.map((node) => [node.path, node])), [nodes]);
      const modules = useMemo(
        () =>
          new Map(
            nodes.map((node) => [
              node.path,
              {
                name: node.moduleName,
                kind: node.kind,
                inputs: node.inputs || [],
                outputs: node.outputs || [],
                requiredInputs: node.requiredInputs || [],
              },
            ]),
          ),
        [nodes],
      );
      const edgesData = useMemo(
        () => (experiment.edges && experiment.edges.length ? experiment.edges : deriveRunEdges(nodes)),
        [experiment.edges, nodes],
      );
      const graphForLayout = useMemo(
        () => ({
          nodes: nodes.map((node) => ({ id: node.path, moduleId: node.path })),
          edges: edgesData,
        }),
        [nodes, edgesData],
      );
      const [sizeOverrides, setSizeOverrides] = useState({});
      const baseSizes = useMemo(
        () =>
          new Map(
            nodes.map((node) => [
              node.path,
              nodeSizeFor(modules.get(node.path), direction, node),
            ]),
          ),
        [nodes, modules, direction],
      );
      const sizes = useMemo(
        () =>
          new Map(
            [...baseSizes].map(([path, base]) => {
              const override = sizeOverrides[path];
              return [
                path,
                override
                  ? { width: Math.max(160, override.width), height: Math.max(80, override.height) }
                  : base,
              ];
            }),
          ),
        [baseSizes, sizeOverrides],
      );
      const basePositions = useMemo(
        () => layoutNodes(graphForLayout, modules, direction, baseSizes),
        [graphForLayout, modules, direction, baseSizes],
      );

      const [overrides, setOverrides] = useState({});
      const [view, setView] = useState({ x: 30, y: 24, zoom: 1 });
      const [selectedPath, setSelectedPath] = useState('');
      const [interaction, setInteraction] = useState(null);
      const [outputMenu, setOutputMenu] = useState(null);
      const canvasRef = useRef(null);
      const movedRef = useRef(false);

      useEffect(() => {
        if (!outputMenu) return undefined;
        const close = () => setOutputMenu(null);
        const onPointerDown = (event) => {
          // 画布里的按下可能是拖动节点或平移画布，菜单要跟着端口走，是否关闭交给 pointerup 判断。
          const target = event.target;
          if (target && typeof target.closest === 'function' && target.closest('.ath-run-viewport')) return;
          close();
        };
        const onKey = (event) => {
          if (event.key === 'Escape') close();
        };
        window.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('keydown', onKey);
        window.addEventListener('resize', close);
        return () => {
          window.removeEventListener('pointerdown', onPointerDown);
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('resize', close);
        };
      }, [outputMenu]);

      const openOutputMenu = (event, node, port) => {
        if (node.kind !== 'dataset' && node.status !== 'succeeded') return;
        event.preventDefault();
        event.stopPropagation();
        setSelectedPath(node.path);
        setOutputMenu({
          path: node.path,
          port,
          anchor: event.currentTarget,
          x: Math.min(event.clientX, Math.max(12, window.innerWidth - 210)),
          y: Math.min(event.clientY, Math.max(12, window.innerHeight - 120)),
        });
      };

      const downloadOutput = (pathName, port) => {
        const href = `${API}/experiments/artifact/download?run=${encodeURIComponent(experiment.id)}&node=${encodeURIComponent(
          pathName,
        )}&port=${encodeURIComponent(port)}`;
        const anchor = document.createElement('a');
        anchor.href = href;
        anchor.download = '';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };

      const positions = useMemo(() => {
        const map = new Map();
        for (const node of nodes) {
          const base = basePositions.get(node.path) || { x: 0, y: 0 };
          const override = overrides[node.path];
          map.set(node.path, override ? { x: override.x, y: override.y } : { x: base.x, y: base.y });
        }
        return map;
      }, [nodes, basePositions, overrides]);

      // 菜单锚定在触发它的输出端口上：拖动节点、平移或缩放画布后重新测量，菜单跟着端口走。
      useLayoutEffect(() => {
        if (!outputMenu) return;
        const anchor = outputMenu.anchor;
        if (!anchor || !anchor.isConnected) {
          setOutputMenu(null);
          return;
        }
        const rect = anchor.getBoundingClientRect();
        const menuWidth = 210;
        const menuHeight = 128;
        const margin = 8;
        let x;
        let y;
        if (direction === 'vertical') {
          x = rect.left;
          y = rect.bottom + 8;
          if (y + menuHeight > window.innerHeight - margin) y = rect.top - menuHeight - 8;
        } else {
          x = rect.right + 8;
          y = rect.top - 4;
          if (x + menuWidth > window.innerWidth - margin) x = rect.left - menuWidth - 8;
        }
        x = Math.max(margin, Math.min(x, window.innerWidth - menuWidth - margin));
        y = Math.max(margin, Math.min(y, window.innerHeight - menuHeight - margin));
        if (x !== outputMenu.x || y !== outputMenu.y) setOutputMenu({ ...outputMenu, x, y });
      }, [outputMenu, view, positions, sizes, direction]);

      const viewRef = useRef(view);
      viewRef.current = view;
      const positionsRef = useRef(positions);
      positionsRef.current = positions;
      const sizesRef = useRef(sizes);
      sizesRef.current = sizes;
      const modulesRef = useRef(modules);
      modulesRef.current = modules;
      const directionRef = useRef(direction);
      directionRef.current = direction;
      const nodesRef = useRef(nodes);
      nodesRef.current = nodes;

      const startNodeResize = (event, node) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        setSelectedPath(node.path);
        const position = positionsRef.current.get(node.path) || { x: 0, y: 0 };
        const size = sizesRef.current.get(node.path);
        if (!size) return;
        setInteraction({
          type: 'resize',
          path: node.path,
          startX: event.clientX,
          startY: event.clientY,
          origin: { ...position, width: size.width, height: size.height },
        });
      };

      const fitTo = useCallback((positionMap) => {
        const element = canvasRef.current;
        if (!element) return;
        const bounds = canvasBounds(
          { nodes: nodesRef.current },
          positionMap,
          modulesRef.current,
          directionRef.current,
          sizesRef.current,
        );
        const view = fitViewToBounds(element, bounds, 50, 1.1);
        if (view) setView(view);
      }, []);

      useEffect(() => {
        setOverrides({});
        setSizeOverrides({});
        setOutputMenu(null);
        setSelectedPath('');
        setInteraction(null);
        const frame = requestAnimationFrame(() => fitTo(positionsRef.current));
        return () => cancelAnimationFrame(frame);
      }, [experiment.id, fitTo]);

      const { zoomBy, zoomTo } = useCanvasZoom(canvasRef, setView);

      useEffect(() => {
        if (!interaction) return undefined;
        movedRef.current = false;
        const onMove = (event) => {
          if (!movedRef.current && (Math.abs(event.clientX - interaction.startX) > 3 || Math.abs(event.clientY - interaction.startY) > 3)) {
            movedRef.current = true;
          }
          if (interaction.type === 'pan') {
            setView({
              ...interaction.origin,
              x: interaction.origin.x + event.clientX - interaction.startX,
              y: interaction.origin.y + event.clientY - interaction.startY,
            });
            return;
          }
          if (interaction.type === 'node') {
            const zoom = viewRef.current.zoom;
            const x = interaction.origin.x + (event.clientX - interaction.startX) / zoom;
            const y = interaction.origin.y + (event.clientY - interaction.startY) / zoom;
            setOverrides((previous) => ({ ...previous, [interaction.path]: { x, y } }));
            return;
          }
          if (interaction.type === 'resize') {
            const zoom = viewRef.current.zoom;
            const dx = (event.clientX - interaction.startX) / zoom;
            const dy = (event.clientY - interaction.startY) / zoom;
            const origin = interaction.origin;
            const width = Math.max(160, Math.min(2400, origin.width + dx));
            const height = Math.max(80, Math.min(2400, origin.height + dy));
            setSizeOverrides((previous) => ({ ...previous, [interaction.path]: { width, height } }));
          }
        };
        const onUp = () => {
          setInteraction(null);
          // 只是单击（没有拖动）时关闭输出菜单；拖动时菜单保持打开并跟随端口。
          if (!movedRef.current) setOutputMenu(null);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        // 指针在窗口外松开时收不到 pointerup；失焦时结束拖动，避免节点一直跟着鼠标。
        window.addEventListener('blur', onUp);
        return () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          window.removeEventListener('blur', onUp);
        };
      }, [interaction]);

      const { geometry: edgeGeometry } = useCanvasEdges({
        edges: edgesData,
        nodeById: nodeByPath,
        modules,
        positions,
        sizes,
        direction,
      });

      const bounds = canvasBounds({ nodes }, positions, modules, direction, sizes);
      const padding = 500;
      const svgLeft = bounds.minX - padding;
      const svgTop = bounds.minY - padding;
      const svgWidth = bounds.width + padding * 2;
      const svgHeight = bounds.height + padding * 2;
      const selectedNode = selectedPath ? nodeByPath.get(selectedPath) : null;

      return h(
        'div',
        { className: 'ath-run-canvas' },
        h(
          'div',
          {
            className: 'ath-canvas-viewport ath-run-viewport',
            ref: canvasRef,
            onPointerDown: (event) => {
              if (event.button !== 0) return;
              setSelectedPath('');
              setInteraction({
                type: 'pan',
                startX: event.clientX,
                startY: event.clientY,
                origin: { ...viewRef.current },
              });
            },
            onContextMenu: (event) => {
              event.preventDefault();
              if (outputMenu) setOutputMenu(null);
            },
          },
          nodes.length
            ? h(
                'div',
                {
                  className: 'ath-canvas-layer',
                  style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` },
                },
                h(
                  'svg',
                  {
                    className: 'ath-edges',
                    width: svgWidth,
                    height: svgHeight,
                    viewBox: `${svgLeft} ${svgTop} ${svgWidth} ${svgHeight}`,
                    style: { left: svgLeft, top: svgTop, position: 'absolute' },
                    'aria-hidden': 'true',
                  },
                  h(
                    'defs',
                    null,
                    h(
                      'marker',
                      {
                        id: 'ath-run-arrow',
                        viewBox: '0 0 10 10',
                        refX: 8,
                        refY: 5,
                        markerWidth: 6,
                        markerHeight: 6,
                        orient: 'auto-start-reverse',
                      },
                      h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--ath-edge)' }),
                    ),
                  ),
                  edgeGeometry.map((edge) =>
                    h('path', {
                      key: edge.id,
                      d: edge.d,
                      className: 'ath-run-edge',
                      markerEnd: 'url(#ath-run-arrow)',
                    }),
                  ),
                ),
                nodes.map((node) => {
                  const module = modules.get(node.path);
                  const ports = modulePorts(module);
                  const position = positions.get(node.path) || { x: 0, y: 0 };
                  const size = sizes.get(node.path) || nodeSizeFor(module, direction, node);
                  const group = node.kind === 'dataset' ? 'dataset' : RUN_STATUS_GROUP[node.status] || 'pending';
                  const role = effectiveNodeRole(node, module || { kind: node.kind });
                  const rows = Math.max(ports.inputs.length, ports.outputs.length);
                  const requiredInputs = new Set(module && Array.isArray(module.requiredInputs) ? module.requiredInputs : []);
                  return h(
                    'div',
                    {
                      key: node.path,
                      className: 'ath-node-card ath-run-node',
                      'data-selected': node.path === selectedPath ? 'true' : 'false',
                      'data-kind': node.kind || 'command',
                      'data-role': role,
                      'data-direction': direction,
                      'data-group': group,
                      title: [
                        `id=${node.moduleId}`,
                        ...nodeInfoPairs(module, node).map(([key, value]) => `${key}=${value}`),
                      ].join('\n'),
                      style: { left: position.x, top: position.y, width: size.width, height: size.height },
                      onPointerDown: (event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        if (outputMenu && outputMenu.path !== node.path) setOutputMenu(null);
                        setSelectedPath(node.path);
                        const origin = positionsRef.current.get(node.path) || { x: 0, y: 0 };
                        setInteraction({
                          type: 'node',
                          path: node.path,
                          startX: event.clientX,
                          startY: event.clientY,
                          origin,
                        });
                      },
                    },
                    node.kind === 'dataset'
                      ? null
                      : h('span', {
                          className: 'ath-run-status-dot',
                          title: runStatusLabel(t, node.status),
                        }),
                    h(
                      'div',
                      { className: 'ath-node-head' },
                      h('span', { className: 'ath-node-title' }, node.label || node.path),
                      h(
                        'span',
                        { className: 'ath-node-sub' },
                        `${
                          node.kind === 'dataset'
                            ? t('modules.kind.dataset')
                            : runStatusLabel(t, node.status)
                        } · ${node.moduleName || node.moduleId} · ${tr(t, 'modules.versionLabel', {
                          version: node.moduleVersion || 1,
                        })}`,
                      ),
                    ),
                    h(NodeInfo, { node, module, rows, direction, height: size.height }),
                    direction === 'vertical'
                      ? h(
                          'div',
                          { className: 'ath-node-vports' },
                          h(
                            'div',
                            { className: 'ath-node-vports-row ath-node-vports-top' },
                            ports.inputs.length
                              ? ports.inputs.map((port) =>
                                  h(
                                    'span',
                                    {
                                      key: `in-${port}`,
                                      className: 'ath-vport-name',
                                      'data-required': requiredInputs.has(port) ? 'true' : 'false',
                                      title: portTypeHint(
                                        t,
                                        port,
                                        node.inputTypes && node.inputTypes[port],
                                      ),
                                    },
                                    `${port}${requiredInputs.has(port) ? ' *' : ''}`,
                                  ),
                                )
                              : null,
                          ),
                          h(
                            'div',
                            { className: 'ath-node-vports-row ath-node-vports-bottom' },
                            ports.outputs.map((port) =>
                              h(
                                'span',
                                {
                                  key: `out-${port}`,
                                  className: 'ath-vport-name',
                                  title: portTypeHint(
                                    t,
                                    port,
                                    node.outputTypes && node.outputTypes[port],
                                  ),
                                  onPointerDown: (event) => event.stopPropagation(),
                                  onContextMenu: (event) => openOutputMenu(event, node, port),
                                },
                                port,
                              ),
                            ),
                          ),
                        )
                      : rows
                        ? h(
                            'div',
                            { className: 'ath-node-ports' },
                            Array.from({ length: rows }).map((_, row) =>
                              h(
                                'div',
                                { className: 'ath-port-row', key: row },
                                h(
                                  'span',
                                  {
                                    className: 'ath-port-name ath-port-in-name',
                                    'data-required': requiredInputs.has(ports.inputs[row]) ? 'true' : 'false',
                                    title: ports.inputs[row]
                                      ? portTypeHint(
                                          t,
                                          ports.inputs[row],
                                          node.inputTypes && node.inputTypes[ports.inputs[row]],
                                        )
                                      : undefined,
                                  },
                                  `${ports.inputs[row] || ''}${requiredInputs.has(ports.inputs[row]) ? ' *' : ''}`,
                                ),
                                h(
                                  'span',
                                  {
                                    className: 'ath-port-name ath-port-out-name',
                                    title: ports.outputs[row]
                                      ? portTypeHint(
                                          t,
                                          ports.outputs[row],
                                          node.outputTypes && node.outputTypes[ports.outputs[row]],
                                        )
                                      : undefined,
                                    onPointerDown: ports.outputs[row]
                                      ? (event) => event.stopPropagation()
                                      : undefined,
                                    onContextMenu: ports.outputs[row]
                                      ? (event) => openOutputMenu(event, node, ports.outputs[row])
                                      : undefined,
                                  },
                                  ports.outputs[row] || '',
                                ),
                              ),
                            ),
                          )
                        : null,
                    ports.inputs.map((port, index) =>
                      h('div', {
                        key: `in-${port}`,
                        className: `ath-port-dot ath-run-port ath-port-in${requiredInputs.has(port) ? ' ath-port-required' : ''}${direction === 'vertical' ? ' ath-port-top' : ''}`,
                        title: portTypeHint(
                          t,
                          port,
                          node.inputTypes && node.inputTypes[port],
                        ),
                        style:
                          direction === 'vertical'
                            ? { left: portX(index, ports.inputs.length, size.width) - 5, top: -5 }
                            : { top: portTop(index) - 5 },
                      }),
                    ),
                    ports.outputs.map((port, index) =>
                      h('div', {
                        key: `out-${port}`,
                        className: `ath-port-dot ath-run-port ath-run-port-output ath-port-out${direction === 'vertical' ? ' ath-port-bottom' : ''}`,
                        title: portTypeHint(
                          t,
                          port,
                          node.outputTypes && node.outputTypes[port],
                        ),
                        onPointerDown: (event) => event.stopPropagation(),
                        onContextMenu: (event) => openOutputMenu(event, node, port),
                        style:
                          direction === 'vertical'
                            ? { left: portX(index, ports.outputs.length, size.width) - 5, top: size.height - 5 }
                            : { top: portTop(index) - 5 },
                      }),
                    ),
                    h('div', {
                      className: 'ath-node-resize-grip',
                      role: 'button',
                      title: t('canvas.resizeNode'),
                      'aria-label': t('canvas.resizeNode'),
                      onPointerDown: (event) => startNodeResize(event, node),
                    }),
                  );
                }),
              )
            : h('div', { className: 'ath-canvas-empty' }, h('strong', null, t('runs.noNodes'))),
          h(
            'div',
            { className: 'ath-run-legend', onPointerDown: (event) => event.stopPropagation() },
            ['succeeded', 'running', 'failed', 'pending'].map((group) =>
              h(
                'span',
                { className: 'ath-run-legend-item', key: group },
                h('i', { className: 'ath-run-legend-dot', 'data-group': group }),
                runStatusLabel(t, group),
              ),
            ),
          ),
          h(
            'div',
            { className: 'ath-canvas-tools', onPointerDown: (event) => event.stopPropagation() },
            h(
              'button',
              {
                type: 'button',
                className: 'ath-btn ath-btn-ghost',
                onClick: () => {
                  setOverrides({});
                  setSizeOverrides({});
                  requestAnimationFrame(() => fitTo(basePositions));
                },
              },
              t('canvas.tidy'),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'ath-btn ath-btn-ghost',
                onClick: () => {
                  const sizes = [...baseSizes.values()];
                  const width = sizes.length ? Math.max(...sizes.map((size) => size.width)) : 200;
                  const height = sizes.length ? Math.max(...sizes.map((size) => size.height)) : 94;
                  const uniform = new Map(nodes.map((node) => [node.path, { width, height }]));
                  const uniformPositions = layoutNodes(graphForLayout, modules, direction, uniform);
                  // 统一的尺寸要连同按新尺寸排好的坐标一起生效，否则节点会叠在旧布局里。
                  setOverrides(
                    Object.fromEntries(
                      [...uniformPositions].map(([path, position]) => [path, { x: position.x, y: position.y }]),
                    ),
                  );
                  setSizeOverrides(Object.fromEntries([...uniform]));
                  setSelectedPath('');
                  requestAnimationFrame(() => fitTo(uniformPositions));
                },
                title: t('canvas.resetHint'),
              },
              t('canvas.reset'),
            ),
            h('span', { className: 'ath-tool-sep' }),
            h('button', { type: 'button', className: 'ath-icon-btn', onClick: () => zoomBy(1 / 1.2), title: t('canvas.zoomOut') }, '−'),
            h(
              'button',
              { type: 'button', className: 'ath-zoom-value', onClick: () => zoomTo(1), title: t('canvas.zoomReset') },
              `${Math.round(view.zoom * 100)}%`,
            ),
            h('button', { type: 'button', className: 'ath-icon-btn', onClick: () => zoomBy(1.2), title: t('canvas.zoomIn') }, '+'),
          ),
          selectedNode
            ? h(
                'div',
                { className: 'ath-run-nodebar', onPointerDown: (event) => event.stopPropagation() },
                h(
                  'div',
                  { className: 'ath-run-nodebar-main' },
                  selectedNode.kind === 'dataset'
                    ? h(
                        'span',
                        { className: 'ath-badge', 'data-kind': 'dataset' },
                        t('modules.kind.dataset'),
                      )
                    : h(
                        'span',
                        { className: 'ath-status', 'data-status': selectedNode.status },
                        runStatusLabel(t, selectedNode.status),
                      ),
                  h('strong', { className: 'ath-run-nodebar-title' }, selectedNode.label || selectedNode.path),
                  h('code', { className: 'ath-run-nodebar-path' }, selectedNode.path),
                  h(
                    'span',
                    { className: 'ath-run-nodebar-meta' },
                    tr(t, 'modules.versionLabel', { version: selectedNode.moduleVersion || 1 }),
                  ),
                  selectedNode.kind === 'dataset'
                    ? null
                    : h('span', { className: 'ath-run-nodebar-meta' }, formatDuration(selectedNode.startedAt, selectedNode.endedAt)),
                  selectedNode.kind !== 'dataset' &&
                  selectedNode.exitCode !== null &&
                  selectedNode.exitCode !== undefined
                    ? h('span', { className: 'ath-run-nodebar-meta' }, `${t('experiments.exitCode')} ${selectedNode.exitCode}`)
                    : null,
                ),
                selectedNode.error ? h('div', { className: 'ath-run-nodebar-error' }, selectedNode.error) : null,
                h(
                  'button',
                  { type: 'button', className: 'ath-btn', onClick: () => onOpenLog(experiment.id, selectedNode) },
                  t('experiments.log'),
                ),
              )
            : h('div', { className: 'ath-run-hint' }, t('canvas.runHint')),
          outputMenu
            ? h(
                'div',
                {
                  className: 'ath-output-menu',
                  style: { left: outputMenu.x, top: outputMenu.y },
                  onPointerDown: (event) => event.stopPropagation(),
                  onContextMenu: (event) => event.preventDefault(),
                },
                h(
                  'div',
                  { className: 'ath-output-menu-head' },
                  h('span', null, t('runs.outputMenu')),
                  h('code', null, `${outputMenu.path} · ${outputMenu.port}`),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      const node = nodeByPath.get(outputMenu.path);
                      const port = outputMenu.port;
                      setOutputMenu(null);
                      if (node) onViewOutput(experiment.id, node, port);
                    },
                  },
                  t('runs.viewOutput'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      downloadOutput(outputMenu.path, outputMenu.port);
                      setOutputMenu(null);
                    },
                  },
                  t('runs.downloadOutput'),
                ),
              )
            : null,
        ),
      );
    }

// ---- client/src/70-experiment-editor.js ----
    function ExperimentEditor({
      t,
      modules,
      graphs,
      revision,
      environments,
      draft,
      onDraftChange,
      onPersistState,
      onSave,
      onSaveAs,
      onSubmit,
      onMergeSubgraph,
      onFlattenSubgraph,
      dirty,
      onBack,
      onOpenSubgraph,
      onDelete,
      onToast,
      onError,
      saving,
      errors,
      subgraph,
    }) {
      const graph = draft.graph;
      const direction = graph.layout === 'horizontal' ? 'horizontal' : 'vertical';
      const moduleById = useMemo(() => new Map(modules.map((module) => [module.id, module])), [modules]);
      const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
      const sizes = useMemo(
        () =>
          new Map(
            graph.nodes.map((node) => [
              node.id,
              nodeSizeFor(moduleById.get(node.moduleId), direction, node),
            ]),
          ),
        [graph.nodes, moduleById, direction],
      );
      const layoutPositions = useMemo(
        () => layoutNodes(graph, moduleById, direction, sizes),
        [graph, moduleById, direction, sizes],
      );
      const positions = useMemo(() => {
        const map = new Map();
        for (const node of graph.nodes) {
          const fallback = layoutPositions.get(node.id) || { x: 0, y: 0 };
          map.set(
            node.id,
            Number.isFinite(node.x) && Number.isFinite(node.y) ? { x: node.x, y: node.y } : { x: fallback.x, y: fallback.y },
          );
        }
        return map;
      }, [graph, layoutPositions]);

      const [view, setView] = useState(() => draft.view || { x: 30, y: 24, zoom: 1 });
      const [selection, setSelection] = useState(() => draft.selection || { nodes: [], edges: [] });
      const [saveMenu, setSaveMenu] = useState(null);
      const [selectionMenu, setSelectionMenu] = useState(null);
      const [interaction, setInteraction] = useState(null);
      const [marquee, setMarquee] = useState(null);
      const [connecting, setConnecting] = useState(null);
      const [paletteQuery, setPaletteQuery] = useState('');
      const [paletteFilter, setPaletteFilter] = useState('all');
      const [dragOver, setDragOver] = useState(false);
      const [sidebarWidth, setSidebarWidth] = useState(() => {
        try {
          const value = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
          if (Number.isFinite(value) && value >= 260 && value <= 640) return value;
        } catch {
          // localStorage 不可用时使用默认值。
        }
        return 340;
      });
      const [paletteHeight, setPaletteHeight] = useState(() => {
        try {
          const value = Number(localStorage.getItem(PALETTE_HEIGHT_KEY));
          if (Number.isFinite(value) && value >= 140) return value;
        } catch {
          // 同上。
        }
        return 280;
      });
      const [cycleNotice, setCycleNotice] = useState('');
      const cycleTimer = useRef(null);

      const canvasRef = useRef(null);
      const inspectorRef = useRef(null);
      const editorRef = useRef(null);
      const sideRef = useRef(null);
      const draggingRef = useRef(false);
      const viewRef = useRef(view);
      viewRef.current = view;
      const graphRef = useRef(graph);
      graphRef.current = graph;
      const positionsRef = useRef(positions);
      positionsRef.current = positions;
      const sizesRef = useRef(sizes);
      sizesRef.current = sizes;
      const directionRef = useRef(direction);
      directionRef.current = direction;
      const moduleByIdRef = useRef(moduleById);
      moduleByIdRef.current = moduleById;
      const selectionRef = useRef(selection);
      selectionRef.current = selection;
      const draftRef = useRef(draft);
      draftRef.current = draft;
      const persistRef = useRef(onPersistState);
      persistRef.current = onPersistState;

      // 离开编辑器（切 tab、切编辑标签）时把视口与选中项写回这个草稿，
      // 再次打开同一个编辑标签时恢复离开时的状态。
      useEffect(
        () => () => {
          if (persistRef.current) {
            persistRef.current({ view: viewRef.current, selection: selectionRef.current });
          }
        },
        [],
      );

      const paletteItems = useMemo(() => {
        const query = paletteQuery.trim().toLowerCase();
        return modules
          .filter((module) => paletteFilter === 'all' || module.kind === paletteFilter)
          .filter((module) => {
            if (!query) return true;
            const ports = modulePorts(module);
            const haystack = [
              module.name,
              module.id,
              module.description,
              module.kind,
              t(`modules.kind.${module.kind}`),
              module.datasetUri || '',
              module.subgraphName || '',
              module.graphId || '',
              ...ports.inputs,
              ...ports.outputs,
            ]
              .join(' ')
              .toLowerCase();
            return haystack.includes(query);
          });
      }, [modules, paletteQuery, paletteFilter, t, revision]);

      const modulesByNode = useMemo(
        () => new Map(graph.nodes.map((node) => [node.id, moduleById.get(node.moduleId)])),
        [graph.nodes, moduleById],
      );

      const { portPoint, geometry: edgeGeometry } = useCanvasEdges({
        edges: graph.edges,
        nodeById,
        modules: modulesByNode,
        positions,
        sizes,
        direction,
      });

      const fitTo = useCallback((positionMap, sizeMap, dir, maxZoom = 1.15) => {
        const element = canvasRef.current;
        if (!element) return;
        const bounds = canvasBounds(graphRef.current, positionMap, moduleByIdRef.current, dir, sizeMap);
        const view = fitViewToBounds(element, bounds, 54, maxZoom);
        if (view) setView(view);
      }, []);

      const mountedGraphRef = useRef(draft.graph.id);
      const restoredViewRef = useRef(Boolean(draft.view));
      useEffect(() => {
        const graphChanged = mountedGraphRef.current !== draft.graph.id;
        mountedGraphRef.current = draft.graph.id;
        if (!graphChanged && restoredViewRef.current) {
          // 切回这个编辑标签时沿用离开前的视口与选中项，不重新适配。
          restoredViewRef.current = false;
          return undefined;
        }
        restoredViewRef.current = false;
        setSelection({ nodes: [], edges: [] });
        setInteraction(null);
        setMarquee(null);
        setConnecting(null);
        const frame = requestAnimationFrame(() =>
          fitTo(positionsRef.current, sizesRef.current, directionRef.current),
        );
        return () => cancelAnimationFrame(frame);
      }, [draft.graph.id, fitTo]);

      useEffect(() => {
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(Math.round(sidebarWidth)));
        } catch {
          // 记住分栏宽度是尽力而为。
        }
      }, [sidebarWidth]);

      useEffect(() => {
        try {
          localStorage.setItem(PALETTE_HEIGHT_KEY, String(Math.round(paletteHeight)));
        } catch {
          // 记住右侧栏高度占比是尽力而为。
        }
      }, [paletteHeight]);

      useEffect(
        () => () => {
          if (cycleTimer.current) window.clearTimeout(cycleTimer.current);
        },
        [],
      );

      const { zoomBy, zoomTo } = useCanvasZoom(canvasRef, setView);

      const applyLayout = useCallback(
        (fit, clearSelection, resetSizes = false) => {
          const nextDirection = directionRef.current;
          const current = draftRef.current;
          let nextSizes = sizesRef.current;
          if (resetSizes && current.graph.nodes.length) {
            const defaults = current.graph.nodes.map((node) =>
              nodeSizeFor(moduleByIdRef.current.get(node.moduleId), nextDirection),
            );
            const width = Math.max(...defaults.map((size) => size.width));
            const height = Math.max(...defaults.map((size) => size.height));
            nextSizes = new Map(current.graph.nodes.map((node) => [node.id, { width, height }]));
          }
          const layout = layoutNodes(current.graph, moduleByIdRef.current, nextDirection, nextSizes);
          onDraftChange({
            ...current,
            graph: {
              ...current.graph,
              nodes: current.graph.nodes.map((node) => {
                const position = layout.get(node.id);
                const size = resetSizes ? nextSizes.get(node.id) : null;
                return position
                  ? {
                      ...node,
                      x: position.x,
                      y: position.y,
                      ...(size ? { width: size.width, height: size.height } : {}),
                    }
                  : node;
              }),
            },
          });
          if (clearSelection) setSelection({ nodes: [], edges: [] });
          if (fit) requestAnimationFrame(() => fitTo(layout, nextSizes, nextDirection));
        },
        [fitTo, onDraftChange],
      );

      const setDirection = (nextDirection) => {
        if (nextDirection === direction) return;
        writeLayoutPreference(nextDirection);
        const current = draftRef.current;
        const nextSizes = new Map(
          current.graph.nodes.map((node) => [
            node.id,
            // 带上节点自己的宽高覆盖，布局与渲染看到的尺寸才一致。
            nodeSizeFor(moduleByIdRef.current.get(node.moduleId), nextDirection, node),
          ]),
        );
        const nextGraph = { ...current.graph, layout: nextDirection };
        const layout = layoutNodes(nextGraph, moduleByIdRef.current, nextDirection, nextSizes);
        onDraftChange({
          ...current,
          graph: {
            ...nextGraph,
            nodes: current.graph.nodes.map((node) => {
              const position = layout.get(node.id);
              return position ? { ...node, x: position.x, y: position.y } : node;
            }),
          },
        });
        setSelection({ nodes: [], edges: [] });
        requestAnimationFrame(() => fitTo(layout, nextSizes, nextDirection));
      };

      const deleteSelection = useCallback(() => {
        const current = draftRef.current;
        const selected = selectionRef.current;
        if (!selected.nodes.length && !selected.edges.length) return;
        const nodeIds = new Set(selected.nodes);
        const edgeIds = new Set(selected.edges);
        const nextGraph = {
          ...current.graph,
          nodes: current.graph.nodes.filter((node) => !nodeIds.has(node.id)),
          edges: current.graph.edges.filter(
            (edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.from) && !nodeIds.has(edge.to),
          ),
        };
        onDraftChange({
          ...current,
          // 被删节点上的子图端口暴露也要一起清掉，否则保存会被校验拦住。
          graph: pruneExposuresForNodes(nextGraph, nodeIds),
        });
        setSelection({ nodes: [], edges: [] });
      }, [onDraftChange]);

      // 菜单里的操作闭包的是打开菜单时的草稿；草稿一变就关掉，免得拿旧数据保存 / 合并。
      useEffect(() => {
        setSelectionMenu(null);
        setSaveMenu(null);
      }, [graph]);

      useEffect(() => {
        const onKey = (event) => {
          const target = event.target;
          const tag = target && target.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;
          if (event.key === 'Escape') {
            setSelection({ nodes: [], edges: [] });
            setInteraction(null);
            setConnecting(null);
            setMarquee(null);
            return;
          }
          if ((event.key === 'Delete' || event.key === 'Backspace') && (selectionRef.current.nodes.length || selectionRef.current.edges.length)) {
            event.preventDefault();
            deleteSelection();
          }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [deleteSelection]);

      const notifyNotice = (message) => {
        setCycleNotice(message);
        if (cycleTimer.current) window.clearTimeout(cycleTimer.current);
        cycleTimer.current = window.setTimeout(() => setCycleNotice(''), 3400);
      };

      const notifyCycle = () => {
        notifyNotice(t('graphs.cycleBlocked'));
      };

      const notifyTypeMismatch = (fromNode, fromPort, fromType, toNode, toPort, toType) => {
        notifyNotice(
          tr(t, 'graphs.typeMismatch', {
            from: fromNode.label || fromNode.id,
            fromPort,
            fromType: t(`modules.type.${fromType}`),
            to: toNode.label || toNode.id,
            toPort,
            toType: t(`modules.type.${toType}`),
          }),
        );
      };

      const addEdge = (fromId, fromPort, toId, toPort) => {
        const current = draftRef.current;
        if (!fromPort || !toPort) return;
        if (current.graph.edges.some((edge) => edge.from === fromId && edge.to === toId && edge.fromPort === fromPort && edge.toPort === toPort)) {
          return;
        }
        const fromNode = current.graph.nodes.find((node) => node.id === fromId);
        const toNode = current.graph.nodes.find((node) => node.id === toId);
        const fromModule = fromNode ? moduleById.get(fromNode.moduleId) : null;
        const toModule = toNode ? moduleById.get(toNode.moduleId) : null;
        const fromType = (fromModule && fromModule.outputTypes && fromModule.outputTypes[fromPort]) || 'string';
        const toType = (toModule && toModule.inputTypes && toModule.inputTypes[toPort]) || 'string';
        if (fromNode && toNode && !portTypesCompatible(fromType, toType)) {
          notifyTypeMismatch(fromNode, fromPort, fromType, toNode, toPort, toType);
          return;
        }
        const candidate = {
          ...current.graph,
          edges: [
            ...current.graph.edges,
            { id: '__cycle-check__', from: fromId, to: toId, fromPort, toPort },
          ],
        };
        if (!localLayers(candidate)) {
          notifyCycle();
          return;
        }
        const edgeId = `edge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
        setCycleNotice('');
        onDraftChange({
          ...current,
          graph: {
            ...current.graph,
            edges: [...current.graph.edges, { id: edgeId, from: fromId, to: toId, fromPort, toPort }],
          },
        });
        setSelection({ nodes: [], edges: [edgeId] });
      };

      useEffect(() => {
        if (!interaction) return undefined;
        const onMove = (event) => {
          if (interaction.type === 'resize-sidebar') {
            const element = editorRef.current;
            if (!element) return;
            const rect = element.getBoundingClientRect();
            const maximum = Math.max(280, Math.min(640, rect.width * 0.55, rect.width - 360));
            setSidebarWidth(Math.min(maximum, Math.max(260, rect.right - event.clientX)));
            return;
          }
          if (interaction.type === 'resize-palette') {
            const element = sideRef.current;
            if (!element) return;
            const rect = element.getBoundingClientRect();
            const maximum = Math.max(160, rect.height - 200);
            setPaletteHeight(Math.min(maximum, Math.max(140, event.clientY - rect.top)));
            return;
          }
          if (interaction.type === 'pan') {
            setView({
              ...interaction.origin,
              x: interaction.origin.x + event.clientX - interaction.startX,
              y: interaction.origin.y + event.clientY - interaction.startY,
            });
            return;
          }
          if (interaction.type === 'node') {
            const zoom = viewRef.current.zoom;
            const dx = (event.clientX - interaction.startX) / zoom;
            const dy = (event.clientY - interaction.startY) / zoom;
            const current = draftRef.current;
            const origins = new Map(interaction.origins.map((item) => [item.id, item]));
            onDraftChange({
              ...current,
              graph: {
                ...current.graph,
                nodes: current.graph.nodes.map((node) =>
                  origins.has(node.id)
                    ? { ...node, x: origins.get(node.id).x + dx, y: origins.get(node.id).y + dy }
                    : node,
                ),
              },
            });
            return;
          }
          if (interaction.type === 'resize-node') {
            const zoom = viewRef.current.zoom;
            const dx = (event.clientX - interaction.startX) / zoom;
            const dy = (event.clientY - interaction.startY) / zoom;
            const origin = interaction.origin;
            const width = Math.max(160, Math.min(2400, origin.width + dx));
            const height = Math.max(80, Math.min(2400, origin.height + dy));
            const current = draftRef.current;
            onDraftChange({
              ...current,
              graph: {
                ...current.graph,
                nodes: current.graph.nodes.map((node) =>
                  node.id === interaction.nodeId
                    ? { ...node, x: origin.x, y: origin.y, width, height }
                    : node,
                ),
              },
            });
            return;
          }
          if (interaction.type === 'marquee') {
            const rect = interaction.rect;
            setMarquee({
              x1: interaction.startX,
              y1: interaction.startY,
              x2: event.clientX - rect.left,
              y2: event.clientY - rect.top,
            });
            return;
          }
          if (interaction.type === 'connect') {
            const element = canvasRef.current;
            if (!element) return;
            const rect = element.getBoundingClientRect();
            const zoom = viewRef.current.zoom;
            setConnecting((current) =>
              current
                ? {
                    ...current,
                    current: {
                      x: (event.clientX - rect.left - viewRef.current.x) / zoom,
                      y: (event.clientY - rect.top - viewRef.current.y) / zoom,
                    },
                  }
                : current,
            );
          }
        };

        const onUp = (event) => {
          if (interaction.type === 'marquee') {
            const rect = interaction.rect;
            const localX = event.clientX - rect.left;
            const localY = event.clientY - rect.top;
            const screen = {
              x1: Math.min(interaction.startX, localX),
              y1: Math.min(interaction.startY, localY),
              x2: Math.max(interaction.startX, localX),
              y2: Math.max(interaction.startY, localY),
            };
            const zoom = viewRef.current.zoom;
            const world = {
              x1: (screen.x1 - viewRef.current.x) / zoom,
              y1: (screen.y1 - viewRef.current.y) / zoom,
              x2: (screen.x2 - viewRef.current.x) / zoom,
              y2: (screen.y2 - viewRef.current.y) / zoom,
            };
            const nodes = [];
            for (const node of graphRef.current.nodes) {
              const position = positionsRef.current.get(node.id);
              const size = sizesRef.current.get(node.id);
              if (!position || !size) continue;
              if (
                position.x < world.x2 &&
                position.x + size.width > world.x1 &&
                position.y < world.y2 &&
                position.y + size.height > world.y1
              ) {
                nodes.push(node.id);
              }
            }
            const edges = [];
            for (const edge of graphRef.current.edges) {
              const fromNode = graphRef.current.nodes.find((node) => node.id === edge.from);
              const toNode = graphRef.current.nodes.find((node) => node.id === edge.to);
              if (!fromNode || !toNode) continue;
              const fromPort = edge.fromPort || modulePorts(moduleByIdRef.current.get(fromNode.moduleId)).outputs[0] || '';
              const toPort = edge.toPort || modulePorts(moduleByIdRef.current.get(toNode.moduleId)).inputs[0] || '';
              const start = portPoint(edge.from, 'output', fromPort);
              const end = portPoint(edge.to, 'input', toPort);
              if (!start || !end) continue;
              const mid = edgeCurve(start, end, directionRef.current).mid;
              if (mid.x >= world.x1 && mid.x <= world.x2 && mid.y >= world.y1 && mid.y <= world.y2) edges.push(edge.id);
            }
            setSelection({ nodes, edges });
            setMarquee(null);
            setInteraction(null);
            return;
          }
          if (interaction.type === 'connect') {
            const target = document.elementFromPoint(event.clientX, event.clientY);
            const portElement = target && target.closest ? target.closest('[data-port-node]') : null;
            if (portElement) {
              const nodeId = portElement.getAttribute('data-port-node');
              const portName = portElement.getAttribute('data-port-name');
              const portKind = portElement.getAttribute('data-port-kind');
              const from = interaction.from;
              if (portKind !== from.kind && nodeId !== from.nodeId) {
                const outputSide = from.kind === 'output' ? from : { nodeId, port: portName };
                const inputSide = from.kind === 'input' ? from : { nodeId, port: portName };
                addEdge(outputSide.nodeId, outputSide.port, inputSide.nodeId, inputSide.port);
              }
            }
            setConnecting(null);
            setInteraction(null);
            return;
          }
          setInteraction(null);
        };

        // 指针在窗口外松开时收不到 pointerup；失焦时结束拖动 / 连线，避免卡在交互状态。
        const onBlur = () => {
          setInteraction(null);
          setMarquee(null);
          setConnecting(null);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        window.addEventListener('blur', onBlur);
        return () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          window.removeEventListener('blur', onBlur);
        };
      }, [interaction, onDraftChange]);

      const addModule = (module, anchor) => {
        if (!module) return;
        const current = draftRef.current;
        if (module.kind === 'graph' && module.graphId && current.graph.id) {
          const path = graphReferencePath(graphs, module.graphId, current.graph.id);
          if (path) {
            const labels = path.map(
              (graphId) => (graphs || []).find((graph) => graph.id === graphId)?.name || graphId,
            );
            const message = tr(t, 'graphs.cyclicReference', {
              name: module.subgraphName || module.name,
              path: labels.join(' → '),
            });
            if (onError) onError(message);
            if (onToast) onToast(message);
            return;
          }
        }
        const id = uniqueNodeId(current.graph, module.id);
        const size = nodeSizeFor(module, directionRef.current);
        const element = canvasRef.current;
        const rect = element ? element.getBoundingClientRect() : null;
        const zoom = viewRef.current.zoom;
        const centerX = anchor ? anchor.x : rect ? (rect.width / 2 - viewRef.current.x) / zoom : 120;
        const centerY = anchor ? anchor.y : rect ? (rect.height / 2 - viewRef.current.y) / zoom : 80;
        const offset = anchor ? 0 : (current.graph.nodes.length % 4) * 18;
        onDraftChange({
          ...current,
          graph: {
            ...current.graph,
            nodes: [
              ...current.graph.nodes,
              {
                id,
                moduleId: module.id,
                label: '',
                params: { ...(module.params || {}) },
                x: centerX - size.width / 2 + offset,
                y: centerY - size.height / 2 + offset,
              },
            ],
          },
        });
        setSelection({ nodes: [id], edges: [] });
      };

      const onCanvasDrop = (event) => {
        event.preventDefault();
        setDragOver(false);
        const moduleId =
          event.dataTransfer.getData('text/aether-module') || event.dataTransfer.getData('text/plain');
        const module = moduleByIdRef.current.get(moduleId);
        if (!module) return;
        const element = canvasRef.current;
        if (!element) return;
        const rect = element.getBoundingClientRect();
        const zoom = viewRef.current.zoom;
        addModule(module, {
          x: (event.clientX - rect.left - viewRef.current.x) / zoom,
          y: (event.clientY - rect.top - viewRef.current.y) / zoom,
        });
      };

      const startSidebarResize = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        setInteraction({ type: 'resize-sidebar' });
      };

      const startPaletteResize = (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        setInteraction({ type: 'resize-palette' });
      };

      const onViewportPointerDown = (event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.button === 0 && event.shiftKey) {
          event.preventDefault();
          setSelection({ nodes: [], edges: [] });
          setMarquee({ x1: event.clientX - rect.left, y1: event.clientY - rect.top, x2: event.clientX - rect.left, y2: event.clientY - rect.top });
          setInteraction({
            type: 'marquee',
            startX: event.clientX - rect.left,
            startY: event.clientY - rect.top,
            rect,
          });
          return;
        }
        if (event.button !== 0 && event.button !== 1) return;
        // 中键拖动时阻止浏览器自带的自动滚动。
        if (event.button === 1) event.preventDefault();
        if (event.button === 0) setSelection({ nodes: [], edges: [] });
        setInteraction({
          type: 'pan',
          startX: event.clientX,
          startY: event.clientY,
          origin: { ...viewRef.current },
        });
      };

      const onNodePointerDown = (event, node) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        setSelectionMenu(null);
        setSaveMenu(null);
        const additive = event.shiftKey;
        let dragIds = [];
        if (additive) {
          dragIds = selectionRef.current.nodes.includes(node.id)
            ? selectionRef.current.nodes.filter((id) => id !== node.id)
            : [...selectionRef.current.nodes, node.id];
          setSelection({ nodes: dragIds, edges: [] });
        } else if (selectionRef.current.nodes.includes(node.id) && selectionRef.current.nodes.length > 0) {
          dragIds = selectionRef.current.nodes;
        } else {
          dragIds = [node.id];
          setSelection({ nodes: dragIds, edges: [] });
        }
        if (!dragIds.length) return;
        const origins = dragIds.map((id) => ({ id, ...(positionsRef.current.get(id) || { x: 0, y: 0 }) }));
        setInteraction({ type: 'node', startX: event.clientX, startY: event.clientY, origins });
      };

      const runMergeSelection = async (ids) => {
        if (!onMergeSubgraph) return;
        const result = await onMergeSubgraph(ids);
        if (result && Array.isArray(result.selectedNodeIds)) {
          setSelection({ nodes: result.selectedNodeIds, edges: [] });
        }
      };

      const runFlattenSelection = async (nodeId) => {
        if (!onFlattenSubgraph) return;
        const result = await onFlattenSubgraph(nodeId);
        if (result && Array.isArray(result.selectedNodeIds)) {
          setSelection({ nodes: result.selectedNodeIds, edges: [] });
        }
      };

      const showSelectionMenu = (x, y, ids, node) => {
        const module = node ? moduleById.get(node.moduleId) : null;
        const subgraphId =
          ids.length === 1 && node && module && module.kind === 'graph' && module.graphId
            ? module.graphId
            : '';
        const items = [];
        if (subgraphId) {
          items.push({
            key: 'editSubgraph',
            label: t('graphs.editSubgraph'),
            onSelect: () => onOpenSubgraph(subgraphId),
          });
        }
        items.push({
          key: 'merge',
          label: t('canvas.mergeSubgraph'),
          disabled: !ids.length,
          onSelect: () => void runMergeSelection(ids),
        });
        if (subgraphId) {
          items.push({
            key: 'flatten',
            label: t('canvas.flattenSubgraph'),
            onSelect: () => void runFlattenSelection(node.id),
          });
        }
        setSelectionMenu({
          x: Math.min(Math.max(12, x), Math.max(12, window.innerWidth - 220)),
          y: Math.min(Math.max(12, y), Math.max(12, window.innerHeight - 120)),
          items,
        });
      };

      const openSelectionMenu = (event, node) => {
        event.preventDefault();
        event.stopPropagation();
        if (saving) return;
        let ids = selectionRef.current.nodes;
        if (!ids.includes(node.id)) {
          ids = [node.id];
          setSelection({ nodes: ids, edges: [] });
        }
        showSelectionMenu(event.clientX, event.clientY, ids, node);
      };

      const openCanvasMenu = (event) => {
        event.preventDefault();
        if (saving) return;
        const ids = selectionRef.current.nodes;
        if (!ids.length) return;
        const node = ids.length === 1 ? graph.nodes.find((item) => item.id === ids[0]) : null;
        showSelectionMenu(event.clientX, event.clientY, ids, node);
      };

      const isExposed = (side, nodeId, port) => {
        const list = side === 'input' ? graph.exposedInputs : graph.exposedOutputs;
        return (list || []).some((item) => item.nodeId === nodeId && item.port === port);
      };

      const updateExposure = (side, node, port, module, remove) => {
        const current = draftRef.current;
        const key = side === 'input' ? 'exposedInputs' : 'exposedOutputs';
        const list = Array.isArray(current.graph[key]) ? current.graph[key] : [];
        let next;
        if (remove) {
          next = list.filter((item) => !(item.nodeId === node.id && item.port === port));
        } else {
          const names = [...(current.graph.exposedInputs || []), ...(current.graph.exposedOutputs || [])].map(
            (item) => item.name,
          );
          const name = uniquePortName(port, names);
          const type =
            side === 'input'
              ? (module && module.inputTypes && module.inputTypes[port]) || 'string'
              : (module && module.outputTypes && module.outputTypes[port]) || 'string';
          next = [
            ...list.filter((item) => !(item.nodeId === node.id && item.port === port)),
            {
              name,
              nodeId: node.id,
              port,
              type,
              required:
                side === 'input' &&
                Boolean(module && Array.isArray(module.requiredInputs) && module.requiredInputs.includes(port)),
            },
          ];
        }
        onDraftChange({
          ...current,
          graph: { ...current.graph, [key]: next, interfaceExplicit: true },
        });
        if (onToast) {
          onToast(remove ? t('toast.unexposedPort') : t('toast.exposedPort'));
        }
        setSelectionMenu(null);
      };

      const openPortMenu = (event, node, side, port) => {
        event.preventDefault();
        event.stopPropagation();
        if (saving || !subgraph) return;
        const module = moduleById.get(node.moduleId);
        const exposed = isExposed(side, node.id, port);
        const items = exposed
          ? [
              {
                key: 'remove',
                label: t('graphs.unexposePort'),
                danger: true,
                onSelect: () => updateExposure(side, node, port, module, true),
              },
            ]
          : [
              {
                key: 'add',
                label: side === 'input' ? t('graphs.exposeInput') : t('graphs.exposeOutput'),
                onSelect: () => updateExposure(side, node, port, module, false),
              },
            ];
        setSelectionMenu({
          x: Math.min(Math.max(12, event.clientX), Math.max(12, window.innerWidth - 220)),
          y: Math.min(Math.max(12, event.clientY), Math.max(12, window.innerHeight - 100)),
          items,
        });
      };

      const onResizePointerDown = (event, node) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        setSelectionMenu(null);
        setSaveMenu(null);
        if (!selectionRef.current.nodes.includes(node.id) || selectionRef.current.nodes.length !== 1) {
          setSelection({ nodes: [node.id], edges: [] });
        }
        const position = positionsRef.current.get(node.id) || { x: 0, y: 0 };
        const size =
          sizesRef.current.get(node.id) ||
          nodeSizeFor(moduleByIdRef.current.get(node.moduleId), directionRef.current, node);
        setInteraction({
          type: 'resize-node',
          nodeId: node.id,
          startX: event.clientX,
          startY: event.clientY,
          origin: { x: position.x, y: position.y, width: size.width, height: size.height },
        });
      };

      const onPortPointerDown = (event, nodeId, kind, portName) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        event.preventDefault();
        setSelectionMenu(null);
        setSaveMenu(null);
        const start = portPoint(nodeId, kind, portName);
        if (!start) return;
        setConnecting({ from: { nodeId, port: portName, kind }, start, current: start });
        setInteraction({ type: 'connect', from: { nodeId, port: portName, kind } });
      };

      const onEdgePointerDown = (event, edgeId) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        setSelectionMenu(null);
        setSaveMenu(null);
        const additive = event.shiftKey;
        setSelection((previous) =>
          additive
            ? {
                nodes: previous.nodes,
                edges: previous.edges.includes(edgeId)
                  ? previous.edges.filter((id) => id !== edgeId)
                  : [...previous.edges, edgeId],
              }
            : { nodes: [], edges: [edgeId] },
        );
      };

      const changeNodeModule = (nodeId, moduleId) => {
        const module = moduleById.get(moduleId);
        if (!module) return;
        const current = draftRef.current;
        const outputs = modulePorts(module).outputs;
        const inputs = modulePorts(module).inputs;
        const nodes = current.graph.nodes.map((node) =>
          node.id === nodeId ? { ...node, moduleId, params: { ...(module.params || {}) } } : node,
        );
        const edges = current.graph.edges.filter((edge) => {
          if (edge.from === nodeId && edge.fromPort && !outputs.includes(edge.fromPort)) return false;
          if (edge.to === nodeId && edge.toPort && !inputs.includes(edge.toPort)) return false;
          return true;
        });
        const nextGraph = { ...current.graph, nodes, edges };
        onDraftChange({
          ...current,
          // 新模块可能没有原来的端口，指向这些端口的子图界面映射要清理掉。
          graph: pruneExposuresForPorts(nextGraph, nodeId, inputs, outputs),
        });
      };

      const patchNode = (nodeId, patch) => {
        const current = draftRef.current;
        onDraftChange({
          ...current,
          graph: {
            ...current.graph,
            nodes: current.graph.nodes.map((node) => (node.id === nodeId ? { ...node, ...patch } : node)),
          },
        });
      };

      const selectedNodes = selection.nodes.map((id) => nodeById.get(id)).filter(Boolean);
      const selectedEdges = selection.edges
        .map((id) => graph.edges.find((edge) => edge.id === id))
        .filter(Boolean);
      const singleNode = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : null;
      const singleEdge = selectedEdges.length === 1 && selectedNodes.length === 0 ? selectedEdges[0] : null;
      const selectedCount = selectedNodes.length + selectedEdges.length;
      const singleNodeId = singleNode ? singleNode.id : '';
      useEffect(() => {
        if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
      }, [singleNodeId]);
      const bounds = canvasBounds(graph, positions, moduleById, direction, sizes);
      const padding = 500;
      const svgLeft = bounds.minX - padding;
      const svgTop = bounds.minY - padding;
      const svgWidth = bounds.width + padding * 2;
      const svgHeight = bounds.height + padding * 2;
      const broken = !localLayers(graph);

      const edgeLabel = (edge) => {
        const fromNode = nodeById.get(edge.from);
        const toNode = nodeById.get(edge.to);
        return `${fromNode ? fromNode.label || fromNode.id : edge.from} · ${edge.fromPort || '—'} → ${
          toNode ? toNode.label || toNode.id : edge.to
        } · ${edge.toPort || '—'}`;
      };

      return h(
        'div',
        { className: 'ath-page ath-page-editor' },
        h(
          'div',
          { className: 'ath-editor-head' },
          h('h2', { className: 'ath-editor-title' }, graph.id ? t('graphEditor.edit') : t('graphEditor.new')),
          draft.isCopy ? h('span', { className: 'ath-badge' }, t('graphEditor.copy')) : null,
          subgraph ? h('span', { className: 'ath-badge' }, t('graphs.subgraph')) : null,
          h(
            'div',
            { className: 'ath-actions' },
            h('button', { type: 'button', className: 'ath-btn', onClick: onBack, disabled: saving }, t('action.back')),
            graph.id
              ? h(
                  'button',
                  { type: 'button', className: 'ath-btn ath-btn-ghost ath-btn-danger', onClick: onDelete, disabled: saving },
                  t('action.delete'),
                )
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'ath-btn',
                onClick: onSubmit,
                disabled: saving || modules.length === 0 || broken || subgraph || !graph.name.trim() || !graph.nodes.length,
                title: subgraph ? t('graphs.subgraphRunHint') : broken ? t('graphs.cycle') : undefined,
              },
              t('experiments.submit'),
            ),
            graph.id
              ? h(
                  'div',
                  { className: 'ath-save-group' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-btn ath-btn-primary',
                      onClick: onSave,
                      disabled: saving || modules.length === 0 || broken,
                      title: broken ? t('graphs.cycle') : undefined,
                    },
                    saving ? t('graphs.saving') : t('graphs.save'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-btn ath-btn-primary ath-save-more',
                      'aria-label': t('graphs.saveMenu'),
                      'aria-haspopup': 'menu',
                      'aria-expanded': saveMenu ? 'true' : 'false',
                      title: t('graphs.saveMenu'),
                      disabled: saving || modules.length === 0 || broken,
                      onClick: (event) => {
                        if (saveMenu) {
                          setSaveMenu(null);
                          return;
                        }
                        const rect = event.currentTarget.getBoundingClientRect();
                        const width = 210;
                        setSaveMenu({
                          x: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
                          y: rect.bottom + 6,
                          items: [
                            { key: 'save', label: t('graphs.save'), onSelect: onSave },
                            { key: 'saveAs', label: t('graphs.saveAs'), onSelect: onSaveAs },
                          ],
                        });
                      },
                    },
                    '▾',
                  ),
                )
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'ath-btn ath-btn-primary',
                    onClick: onSave,
                    disabled: saving || modules.length === 0 || broken,
                    title: broken ? t('graphs.cycle') : undefined,
                  },
                  saving ? t('graphs.saving') : t('graphs.save'),
                ),
          ),
        ),
        dirty
          ? h(
              'div',
              { className: 'ath-hint', style: { marginBottom: 8 } },
              t('graphEditor.unsavedSubmitHint'),
            )
          : null,
        errors.length
          ? h(
              'div',
              { className: 'ath-editor-errors' },
              h('div', { className: 'ath-error', style: { fontWeight: 600, marginBottom: 4 } }, t('graphs.fixErrors')),
              errors.map((error, index) => h('div', { className: 'ath-error', key: index }, `· ${error}`)),
            )
          : null,
        draft.isCopy ? h('div', { className: 'ath-hint', style: { marginBottom: 8 } }, t('graphEditor.copyHint')) : null,
        subgraph
          ? h('div', { className: 'ath-hint', style: { marginBottom: 8 } }, t('graphs.subgraphRunHint'))
          : null,
        h(
          'div',
          { className: 'ath-editor-meta' },
          h('input', {
            className: 'ath-input',
            type: 'text',
            value: graph.name,
            placeholder: t('graphs.name'),
            maxLength: 120,
            onChange: (event) => {
              const current = draftRef.current;
              onDraftChange({ ...current, graph: { ...current.graph, name: event.target.value } });
            },
          }),
          h('input', {
            className: 'ath-input',
            type: 'text',
            value: graph.description,
            placeholder: t('graphs.desc'),
            maxLength: 300,
            onChange: (event) => {
              const current = draftRef.current;
              onDraftChange({ ...current, graph: { ...current.graph, description: event.target.value } });
            },
          }),
        ),
        h(
          'div',
          {
            className: 'ath-editor',
            ref: editorRef,
            style: { '--ath-sidebar-width': `${sidebarWidth}px` },
          },
          h(
            'div',
            { className: 'ath-editor-main' },
            h(
              'div',
              {
                className: 'ath-canvas-viewport',
                ref: canvasRef,
                onPointerDown: onViewportPointerDown,
                onContextMenu: openCanvasMenu,
                onDragEnter: (event) => {
                  event.preventDefault();
                  setDragOver(true);
                },
                onDragOver: (event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                },
                onDragLeave: (event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDragOver(false);
                },
                onDrop: onCanvasDrop,
                'data-panning': interaction && interaction.type === 'pan' ? 'true' : 'false',
                'data-connecting': connecting ? 'true' : 'false',
                'data-dragover': dragOver ? 'true' : 'false',
              },
              graph.nodes.length === 0
                ? h('div', { className: 'ath-canvas-empty' }, h('strong', null, t('graphs.canvasEmpty')))
                : null,
              h(
                'div',
                {
                  className: 'ath-canvas-layer',
                  style: { transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` },
                },
                graph.nodes.length
                  ? h(
                      'svg',
                      {
                        className: 'ath-edges',
                        width: svgWidth,
                        height: svgHeight,
                        viewBox: `${svgLeft} ${svgTop} ${svgWidth} ${svgHeight}`,
                        style: { left: svgLeft, top: svgTop, position: 'absolute' },
                        'aria-hidden': 'true',
                      },
                      h(
                        'defs',
                        null,
                        h(
                          'marker',
                          {
                            id: 'ath-edge-arrow',
                            viewBox: '0 0 10 10',
                            refX: 8,
                            refY: 5,
                            markerWidth: 6,
                            markerHeight: 6,
                            orient: 'auto-start-reverse',
                          },
                          h('path', { d: 'M 0 0 L 10 5 L 0 10 z', fill: 'var(--dsw-alias-border-l2)' }),
                        ),
                      ),
                      edgeGeometry.map((edge) =>
                        h(
                          'g',
                          { key: edge.id },
                          h('path', {
                            d: edge.d,
                            className: 'ath-edge',
                            markerEnd: 'url(#ath-edge-arrow)',
                            'data-selected': selection.edges.includes(edge.id) ? 'true' : 'false',
                          }),
                          h('path', {
                            d: edge.d,
                            className: 'ath-edge-hit',
                            onPointerDown: (event) => onEdgePointerDown(event, edge.id),
                          }),
                        ),
                      ),
                      connecting
                        ? h('path', {
                            d: edgeCurve(connecting.start, connecting.current, direction).d,
                            className: 'ath-edge-pending',
                          })
                        : null,
                    )
                  : null,
                graph.nodes.map((node) => {
                  const module = moduleById.get(node.moduleId);
                  const ports = modulePorts(module);
                  const position = positions.get(node.id) || { x: 0, y: 0 };
                  const size = sizes.get(node.id) || nodeSizeFor(module, direction, node);
                  const selected = selection.nodes.includes(node.id);
                  const rows = Math.max(ports.inputs.length, ports.outputs.length);
                  const requiredInputs = new Set(module && Array.isArray(module.requiredInputs) ? module.requiredInputs : []);
                  const moduleName = module ? module.name : node.moduleId;
                  const nodeSub = moduleName;
                  const role = effectiveNodeRole(node, module);
                  const infoTitle = [
                    `id=${node.moduleId}`,
                    ...nodeInfoPairs(module, node).map(([key, value]) => `${key}=${value}`),
                  ].join('\n');
                  return h(
                    'div',
                    {
                      key: node.id,
                      className: 'ath-node-card',
                      'data-selected': selected ? 'true' : 'false',
                      'data-kind': module ? module.kind : 'command',
                      'data-role': role,
                      'data-direction': direction,
                      title: infoTitle,
                      style: { left: position.x, top: position.y, width: size.width, height: size.height },
                      onPointerDown: (event) => onNodePointerDown(event, node),
                      onContextMenu: (event) => openSelectionMenu(event, node),
                    },
                    h(
                      'div',
                      { className: 'ath-node-head' },
                      h('span', { className: 'ath-node-title' }, node.label || (module ? module.name : node.moduleId)),
                      module ? h('span', { className: 'ath-node-tag' }, t(`nodeRole.${role}`)) : null,
                      h('span', { className: 'ath-node-sub' }, nodeSub),
                    ),
                    h(NodeInfo, { node, module, rows, direction, height: size.height }),
                    direction === 'vertical'
                      ? h(
                          'div',
                          { className: 'ath-node-vports' },
                          h(
                            'div',
                            { className: 'ath-node-vports-row ath-node-vports-top' },
                            ports.inputs.length
                              ? ports.inputs.map((port) =>
                                  h(
                                    'span',
                                    {
                                      key: `in-${port}`,
                                      className: 'ath-vport-name',
                                      'data-required': requiredInputs.has(port) ? 'true' : 'false',
                                      title: portTypeHint(
                                        t,
                                        port,
                                        module.inputTypes && module.inputTypes[port],
                                      ),
                                    },
                                    `${port}${requiredInputs.has(port) ? ' *' : ''}`,
                                  ),
                                )
                              : null,
                          ),
                          h(
                            'div',
                            { className: 'ath-node-vports-row ath-node-vports-bottom' },
                            ports.outputs.map((port) =>
                              h(
                                'span',
                                {
                                  key: `out-${port}`,
                                  className: 'ath-vport-name',
                                  title: portTypeHint(
                                    t,
                                    port,
                                    module.outputTypes && module.outputTypes[port],
                                  ),
                                },
                                port,
                              ),
                            ),
                          ),
                        )
                      : rows
                        ? h(
                            'div',
                            { className: 'ath-node-ports' },
                            Array.from({ length: rows }).map((_, row) =>
                              h(
                                'div',
                                { className: 'ath-port-row', key: row },
                                h(
                                  'span',
                                  {
                                    className: 'ath-port-name ath-port-in-name',
                                    'data-required': requiredInputs.has(ports.inputs[row]) ? 'true' : 'false',
                                    title: ports.inputs[row]
                                      ? portTypeHint(
                                          t,
                                          ports.inputs[row],
                                          module.inputTypes && module.inputTypes[ports.inputs[row]],
                                        )
                                      : undefined,
                                  },
                                  `${ports.inputs[row] || ''}${requiredInputs.has(ports.inputs[row]) ? ' *' : ''}`,
                                ),
                                h(
                                  'span',
                                  {
                                    className: 'ath-port-name ath-port-out-name',
                                    title: ports.outputs[row]
                                      ? portTypeHint(
                                          t,
                                          ports.outputs[row],
                                          module.outputTypes && module.outputTypes[ports.outputs[row]],
                                        )
                                      : undefined,
                                  },
                                  ports.outputs[row] || '',
                                ),
                              ),
                            ),
                          )
                        : null,
                    ports.inputs.map((port, index) =>
                      h('div', {
                        key: `in-${port}`,
                        className: `ath-port-dot ath-port-in${requiredInputs.has(port) ? ' ath-port-required' : ''}${direction === 'vertical' ? ' ath-port-top' : ''}`,
                        style:
                          direction === 'vertical'
                            ? { left: portX(index, ports.inputs.length, size.width) - 6, top: -6 }
                            : { top: portTop(index) - 6 },
                        'data-port-node': node.id,
                        'data-port-name': port,
                        'data-port-kind': 'input',
                        'data-exposed': isExposed('input', node.id, port) ? 'true' : 'false',
                        title: portTypeHint(
                          t,
                          port,
                          module.inputTypes && module.inputTypes[port],
                        ),
                        onPointerDown: (event) => onPortPointerDown(event, node.id, 'input', port),
                        onContextMenu: (event) => openPortMenu(event, node, 'input', port),
                      }),
                    ),
                    ports.outputs.map((port, index) =>
                      h('div', {
                        key: `out-${port}`,
                        className: `ath-port-dot ath-port-out${direction === 'vertical' ? ' ath-port-bottom' : ''}`,
                        style:
                          direction === 'vertical'
                            ? { left: portX(index, ports.outputs.length, size.width) - 6, top: size.height - 6 }
                            : { top: portTop(index) - 6 },
                        'data-port-node': node.id,
                        'data-port-name': port,
                        'data-port-kind': 'output',
                        'data-exposed': isExposed('output', node.id, port) ? 'true' : 'false',
                        title: portTypeHint(
                          t,
                          port,
                          module.outputTypes && module.outputTypes[port],
                        ),
                        onPointerDown: (event) => onPortPointerDown(event, node.id, 'output', port),
                        onContextMenu: (event) => openPortMenu(event, node, 'output', port),
                      }),
                    ),
                    h('div', {
                      className: 'ath-node-resize-grip',
                      role: 'button',
                      title: t('canvas.resizeNode'),
                      'aria-label': t('canvas.resizeNode'),
                      onPointerDown: (event) => onResizePointerDown(event, node),
                    }),
                  );
                }),
                connecting
                  ? h('div', {
                      className: 'ath-connect-origin',
                      style: { left: connecting.start.x - 4, top: connecting.start.y - 4 },
                    })
                  : null,
              ),
              marquee
                ? h('div', {
                    className: 'ath-marquee',
                    style: {
                      left: Math.min(marquee.x1, marquee.x2),
                      top: Math.min(marquee.y1, marquee.y2),
                      width: Math.abs(marquee.x2 - marquee.x1),
                      height: Math.abs(marquee.y2 - marquee.y1),
                    },
                  })
                : null,
              h(
                'div',
                {
                  className: 'ath-canvas-tools',
                  onPointerDown: (event) => event.stopPropagation(),
                },
                h(
                  'div',
                  { className: 'ath-segmented ath-layout-toggle' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-seg-btn',
                      'data-active': direction === 'vertical' ? 'true' : 'false',
                      onClick: () => setDirection('vertical'),
                      title: t('canvas.vertical'),
                    },
                    t('canvas.vertical'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-seg-btn',
                      'data-active': direction === 'horizontal' ? 'true' : 'false',
                      onClick: () => setDirection('horizontal'),
                      title: t('canvas.horizontal'),
                    },
                    t('canvas.horizontal'),
                  ),
                ),
                h('span', { className: 'ath-tool-sep' }),
                h('button', { type: 'button', className: 'ath-btn ath-btn-ghost', onClick: () => applyLayout(false, false) }, t('canvas.tidy')),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ath-btn ath-btn-ghost',
                    onClick: () => applyLayout(true, true, true),
                    title: t('canvas.resetHint'),
                  },
                  t('canvas.reset'),
                ),
                selectedCount
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'ath-btn ath-btn-ghost ath-btn-danger',
                        onClick: deleteSelection,
                      },
                      `${t('canvas.deleteSelected')} (${selectedCount})`,
                    )
                  : null,
                h('span', { className: 'ath-tool-sep' }),
                h('button', { type: 'button', className: 'ath-icon-btn', onClick: () => zoomBy(1 / 1.2), title: t('canvas.zoomOut') }, '−'),
                h(
                  'button',
                  { type: 'button', className: 'ath-zoom-value', onClick: () => zoomTo(1), title: t('canvas.zoomReset') },
                  `${Math.round(view.zoom * 100)}%`,
                ),
                h('button', { type: 'button', className: 'ath-icon-btn', onClick: () => zoomBy(1.2), title: t('canvas.zoomIn') }, '+'),
              ),
              cycleNotice ? h('div', { className: 'ath-canvas-warning' }, cycleNotice) : null,
              h(
                'div',
                { className: 'ath-canvas-hint' },
                subgraph
                  ? `${t('canvas.hint')} · ${t('canvas.subgraphPortHint')}`
                  : t('canvas.hint'),
              ),
            ),
          ),
          h('div', {
            className: 'ath-editor-resizer',
            role: 'separator',
            'aria-orientation': 'vertical',
            'aria-label': t('canvas.resizeSidebar'),
            title: t('canvas.resizeSidebar'),
            onPointerDown: startSidebarResize,
          }),
          h(
            'div',
            { className: 'ath-editor-side', ref: sideRef },
            h(
              'div',
              { className: 'ath-card ath-palette', style: { height: `${paletteHeight}px` } },
              h('div', { className: 'ath-palette-head' }, h('h4', { className: 'ath-section-title' }, t('canvas.paletteTitle'))),
              h('input', {
                className: 'ath-input',
                type: 'search',
                value: paletteQuery,
                placeholder: t('canvas.searchPlaceholder'),
                onChange: (event) => setPaletteQuery(event.target.value),
              }),
              h(
                'div',
                { className: 'ath-chips', style: { marginTop: 8 } },
                ['all', 'command', 'graph', 'dataset'].map((key) =>
                  h(
                    'button',
                    {
                      key,
                      type: 'button',
                      className: 'ath-chip',
                      'data-active': paletteFilter === key ? 'true' : 'false',
                      onClick: () => setPaletteFilter(key),
                    },
                    t(`canvas.filter.${key}`),
                  ),
                ),
              ),
              h('div', { className: 'ath-hint', style: { marginTop: 6 } }, t('canvas.paletteHint')),
              h(
                'div',
                { className: 'ath-palette-list' },
                paletteItems.length
                  ? paletteItems.map((module) => {
                      const ports = modulePorts(module);
                      return h(
                        'button',
                        {
                          key: module.id,
                          type: 'button',
                          className: 'ath-palette-item',
                          draggable: true,
                          onDoubleClick: () => {
                            if (draggingRef.current) return;
                            addModule(module);
                          },
                          onKeyDown: (event) => {
                            if (event.repeat) return;
                            if (event.key !== 'Enter' && event.key !== ' ') return;
                            event.preventDefault();
                            if (!draggingRef.current) addModule(module);
                          },
                          onDragStart: (event) => {
                            draggingRef.current = true;
                            event.dataTransfer.setData('text/aether-module', module.id);
                            event.dataTransfer.setData('text/plain', module.id);
                            event.dataTransfer.effectAllowed = 'copy';
                          },
                          onDragEnd: () => {
                            setDragOver(false);
                            window.setTimeout(() => {
                              draggingRef.current = false;
                            }, 0);
                          },
                          title: t('canvas.paletteHint'),
                        },
                        h(
                          'span',
                          { className: 'ath-palette-row' },
                          h('span', { className: 'ath-palette-name' }, module.name),
                          h('span', { className: 'ath-badge', 'data-kind': module.kind }, t(`modules.kind.${module.kind}`)),
                        ),
                        h(
                          'span',
                          { className: 'ath-palette-meta' },
                          tr(t, 'canvas.portSummary', { inputs: ports.inputs.length, outputs: ports.outputs.length }),
                          (module.requiredInputs || []).length
                            ? ` · ${tr(t, 'modules.requiredCount', { n: module.requiredInputs.length })}`
                            : '',
                          ` · ${t('common.params')} ${Object.keys(module.params || {}).length}`,
                          ` · ${tr(t, 'modules.versionLabel', { version: module.version || 1 })}`,
                          module.environmentName ? ` · ${module.environmentName}` : '',
                        ),
                        h(
                          'span',
                          { className: 'ath-palette-desc' },
                          module.kind === 'dataset'
                            ? module.datasetUri || ''
                            : module.kind === 'graph'
                              ? module.subgraphName || module.graphId || ''
                              : module.description || '',
                        ),
                      );
                    })
                  : h('div', { className: 'ath-hint', style: { padding: '10px 0' } }, t('canvas.emptyPalette')),
              ),
            ),
            h('div', {
              className: 'ath-palette-resizer',
              role: 'separator',
              'aria-orientation': 'horizontal',
              'aria-label': t('canvas.resizePalette'),
              title: t('canvas.resizePalette'),
              onPointerDown: startPaletteResize,
            }),
            h(
              'div',
              { className: 'ath-card ath-inspector', ref: inspectorRef },
              h('h4', { className: 'ath-section-title' }, t('graphs.inspector')),
              singleNode
                ? h(
                    'div',
                    null,
                    (() => {
                      const module = moduleById.get(singleNode.moduleId);
                      const ports = modulePorts(module);
                      const entries = Object.entries(singleNode.params || {});
                      return h(
                        'div',
                        { className: 'ath-module-detail' },
                        h(
                          'div',
                          { className: 'ath-module-detail-head' },
                          h('strong', { className: 'ath-module-detail-name' }, module ? module.name : singleNode.moduleId),
                          module
                            ? h(
                                'span',
                                { className: 'ath-badge', 'data-kind': module.kind },
                                t(`modules.kind.${module.kind}`),
                              )
                            : null,
                          module
                            ? h(
                                'span',
                                { className: 'ath-badge' },
                                tr(t, 'modules.versionLabel', { version: module.version || 1 }),
                              )
                            : null,
                          module
                            ? h(
                                'span',
                                { className: 'ath-node-env' },
                                environmentName(t, environments, module.environmentId, module.environmentName),
                              )
                            : null,
                        ),
                        ports.inputs.length || ports.outputs.length
                          ? h(
                              'div',
                              { className: 'ath-hint' },
                              [
                                ports.inputs.length
                                  ? `${t('canvas.inputs')}: ${ports.inputs.join(', ')}`
                                  : null,
                                ports.outputs.length
                                  ? `${t('canvas.outputs')}: ${ports.outputs.join(', ')}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(' · '),
                            )
                          : null,
                        h(
                          'div',
                          { className: 'ath-param-summary' },
                          entries.length
                            ? entries.map(([key, value]) =>
                                h('span', { className: 'ath-param-chip', key }, `${key}=${value}`),
                              )
                            : h('span', { className: 'ath-hint' }, t('common.noParams')),
                        ),
                        h('div', { className: 'ath-hint', style: { marginTop: 4 } }, t('canvas.nodeParamsHint')),
                      );
                    })(),
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 12 } },
                      h('label', { className: 'ath-label' }, t('graphs.nodeLabel')),
                      h('input', {
                        className: 'ath-input',
                        type: 'text',
                        value: singleNode.label,
                        placeholder: t('graphs.nodeLabelPlaceholder'),
                        maxLength: 120,
                        onChange: (event) => patchNode(singleNode.id, { label: event.target.value }),
                      }),
                    ),
                    h(
                      'div',
                      { className: 'ath-field' },
                      h('label', { className: 'ath-label' }, t('graphs.nodeRole')),
                      h(
                        'select',
                        {
                          className: 'ath-select',
                          value: NODE_ROLE_IDS.includes(singleNode.role) ? singleNode.role : '',
                          onChange: (event) => patchNode(singleNode.id, { role: event.target.value }),
                        },
                        h('option', { value: '' }, t('graphs.nodeRoleDefault')),
                        NODE_ROLE_IDS.map((role) =>
                          h('option', { key: role, value: role }, t(`nodeRole.${role}`)),
                        ),
                      ),
                      h('div', { className: 'ath-hint', style: { marginTop: 4 } }, t('graphs.nodeRoleHint')),
                    ),
                    h(
                      'div',
                      { className: 'ath-field' },
                      h('label', { className: 'ath-label' }, t('graphs.nodeModule')),
                      h(
                        'select',
                        {
                          className: 'ath-select',
                          value: singleNode.moduleId,
                          onChange: (event) => changeNodeModule(singleNode.id, event.target.value),
                        },
                        modules.map((module) => h('option', { key: module.id, value: module.id }, module.name)),
                      ),
                    ),
                    (() => {
                      const module = moduleById.get(singleNode.moduleId);
                      return module && module.kind === 'graph'
                        ? h(
                            'div',
                            { className: 'ath-subgraph-link' },
                            h('div', { className: 'ath-hint', style: { marginTop: 6 } }, tr(t, 'graphs.subgraphTip', { name: module.name })),
                            module.graphId
                              ? h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'ath-btn ath-btn-ghost',
                                    onClick: () => onOpenSubgraph(module.graphId),
                                  },
                                  t('graphs.openSubgraph'),
                                )
                              : null,
                          )
                        : null;
                    })(),
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 12 } },
                      h('label', { className: 'ath-label' }, t('common.params')),
                      h(ParamsEditor, {
                        key: `${singleNode.id}:${singleNode.moduleId}`,
                        t,
                        value: singleNode.params,
                        // 节点参数的类型来自模块定义；节点这层没有独立的类型，改不动所以锁住。
                        types: (moduleById.get(singleNode.moduleId) || {}).paramTypes || {},
                        lockTypes: true,
                        onChange: (params) => patchNode(singleNode.id, { params }),
                      }),
                    ),
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 14 } },
                      h('label', { className: 'ath-label' }, t('graphs.nodeDeps')),
                      h(
                        'div',
                        { className: 'ath-dep-list' },
                        graph.edges
                          .filter((edge) => edge.to === singleNode.id || edge.from === singleNode.id)
                          .map((edge) =>
                            h(
                              'div',
                              { className: 'ath-dep-row', key: edge.id },
                              h('span', { className: 'ath-hint', style: { flex: 1, overflowWrap: 'anywhere' } }, edgeLabel(edge)),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'ath-icon-btn',
                                  title: t('graphs.removeEdge'),
                                  'aria-label': t('graphs.removeEdge'),
                                  onClick: () => {
                                    const current = draftRef.current;
                                    onDraftChange({
                                      ...current,
                                      graph: {
                                        ...current.graph,
                                        edges: current.graph.edges.filter((item) => item.id !== edge.id),
                                      },
                                    });
                                  },
                                },
                                '×',
                              ),
                            ),
                          ),
                        graph.edges.some((edge) => edge.to === singleNode.id || edge.from === singleNode.id)
                          ? null
                          : h('div', { className: 'ath-hint' }, t('graphs.noDeps')),
                      ),
                      h('div', { className: 'ath-hint', style: { marginTop: 8 } }, t('canvas.connectHint')),
                    ),
                    h(
                      'div',
                      { style: { marginTop: 14 } },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'ath-btn ath-btn-ghost ath-btn-danger',
                          onClick: () => {
                            const current = draftRef.current;
                            const nextGraph = {
                              ...current.graph,
                              nodes: current.graph.nodes.filter((item) => item.id !== singleNode.id),
                              edges: current.graph.edges.filter(
                                (edge) => edge.from !== singleNode.id && edge.to !== singleNode.id,
                              ),
                            };
                            onDraftChange({
                              ...current,
                              graph: pruneExposuresForNodes(nextGraph, [singleNode.id]),
                            });
                            setSelection({ nodes: [], edges: [] });
                          },
                        },
                        t('graphs.deleteNode'),
                      ),
                    ),
                  )
                : singleEdge
                  ? h(
                      'div',
                      { className: 'ath-detail', style: { gap: 10 } },
                      h('div', { className: 'ath-hint' }, t('canvas.edgeSelected')),
                      h('div', { className: 'ath-mono', style: { fontSize: 11.5, overflowWrap: 'anywhere' } }, edgeLabel(singleEdge)),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'ath-btn ath-btn-ghost ath-btn-danger',
                          onClick: () => {
                            const current = draftRef.current;
                            onDraftChange({
                              ...current,
                              graph: {
                                ...current.graph,
                                edges: current.graph.edges.filter((edge) => edge.id !== singleEdge.id),
                              },
                            });
                            setSelection({ nodes: [], edges: [] });
                          },
                        },
                        t('graphs.removeEdge'),
                      ),
                    )
                  : selectedCount
                    ? h(
                        'div',
                        { className: 'ath-detail', style: { gap: 10 } },
                        h(
                          'div',
                          { className: 'ath-hint' },
                          `${selectedNodes.length} ${t('common.nodes')} · ${selectedEdges.length} ${t('common.edges')}`,
                        ),
                        h(
                          'button',
                          { type: 'button', className: 'ath-btn ath-btn-ghost ath-btn-danger', onClick: deleteSelection },
                          t('canvas.deleteSelected'),
                        ),
                      )
                    : h('div', { className: 'ath-hint' }, t('graphs.selectNode')),
            ),
            broken ? h('div', { className: 'ath-error' }, t('graphs.cycle')) : null,
          ),
        ),
        saveMenu ? h(ContextMenu, { menu: saveMenu, onClose: () => setSaveMenu(null) }) : null,
        selectionMenu
          ? h(ContextMenu, { menu: selectionMenu, onClose: () => setSelectionMenu(null) })
          : null,
      );
    }

// ---- client/src/80-modules.js ----
    // ---------------------------------------------------------- 模块

    function ModulesView({ t, data, revision, onNew, onEdit, onCopy, onDelete }) {
      const [query, setQuery] = useState('');
      const [filter, setFilter] = useState('all');
      const [menu, setMenu] = useState(null);
      const showMenu = (module, x, y) => {
        setMenu({
          module,
          x: Math.min(Math.max(12, x), Math.max(12, window.innerWidth - 220)),
          y: Math.min(Math.max(12, y), Math.max(12, window.innerHeight - 100)),
        });
      };
      const openMenu = (event, module) => {
        event.preventDefault();
        event.stopPropagation();
        showMenu(module, event.clientX, event.clientY);
      };
      const modules = data.modules || [];
      const keyword = query.trim().toLowerCase();
      const filtered = useMemo(
        () =>
          modules
            .filter((module) => filter === 'all' || module.kind === filter)
            .filter((module) => {
              if (!keyword) return true;
              const haystack = [
                module.name,
                module.id,
                module.description,
                module.kind,
                t(`modules.kind.${module.kind}`),
                module.datasetUri || '',
                module.subgraphName || '',
                module.graphId || '',
                ...(module.inputs || []),
                ...(module.outputs || []),
              ]
                .join(' ')
                .toLowerCase();
              return haystack.includes(keyword);
            }),
        [modules, filter, keyword, t, revision],
      );
      return h(
        'div',
        { className: 'ath-page' },
        h(
          'div',
          { className: 'ath-page-head' },
          h(
            'div',
            null,
            h('h2', { className: 'ath-page-title' }, t('modules.title')),
            h('p', { className: 'ath-page-sub' }, t('modules.subtitle')),
          ),
          h(
            'div',
            { className: 'ath-actions' },
            h('button', { type: 'button', className: 'ath-btn ath-btn-primary', onClick: onNew }, t('modules.new')),
          ),
        ),
        h(
          'div',
          { className: 'ath-card ath-module-toolbar' },
          h('input', {
            className: 'ath-input',
            type: 'search',
            value: query,
            placeholder: t('modules.searchPlaceholder'),
            onChange: (event) => setQuery(event.target.value),
          }),
          h(
            'div',
            { className: 'ath-chips' },
            ['all', 'command', 'dataset'].map((key) =>
              h(
                'button',
                {
                  key,
                  type: 'button',
                  className: 'ath-chip',
                  'data-active': filter === key ? 'true' : 'false',
                  onClick: () => setFilter(key),
                },
                t(`canvas.filter.${key}`),
              ),
            ),
          ),
        ),
        modules.length === 0
          ? h(EmptyState, { title: t('modules.empty') })
          : filtered.length === 0
            ? h(EmptyState, { title: t('modules.emptyResult') })
            : h(
                'div',
                { className: 'ath-card-grid' },
                filtered.map((module) =>
                  h(
                    'div',
                    {
                      className: 'ath-module-card',
                      key: module.id,
                      tabIndex: 0,
                      onContextMenu: (event) => openMenu(event, module),
                      onKeyDown: (event) => {
                        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
                        event.preventDefault();
                        const rect = event.currentTarget.getBoundingClientRect();
                        showMenu(module, rect.left + 28, rect.top + 30);
                      },
                    },
                    h(
                      'div',
                      { className: 'ath-module-head' },
                      h('span', { className: 'ath-module-name' }, module.name),
                      h(
                        'span',
                        { className: 'ath-badge ath-module-version' },
                        tr(t, 'modules.versionLabel', { version: module.version || 1 }),
                      ),
                    ),
                    h('div', { className: 'ath-module-desc' }, module.description || ''),
                    h('div', { className: 'ath-module-id ath-mono' }, module.id),
                  ),
                ),
              ),
        menu
          ? h(ContextMenu, {
              menu: {
                x: menu.x,
                y: menu.y,
                items: [
                  { key: 'copy', label: t('modules.copyId'), onSelect: () => onCopy(menu.module) },
                  { key: 'edit', label: t('modules.edit'), onSelect: () => onEdit(menu.module) },
                  {
                    key: 'delete',
                    label: t('modules.delete'),
                    danger: true,
                    onSelect: () => onDelete(menu.module),
                  },
                ],
              },
              onClose: () => setMenu(null),
            })
          : null,
      );
    }

    function ModuleEditor({ t, data, draft, setDraft, onUploadAsset, onSave, onBack, saving, errors }) {
      const module = draft.module;
      const environments = data.environments || [];
      const currentEnvironment =
        environments.find((item) => item.id === (module.environmentId || 'local')) || environments[0];
      const patch = (values) => setDraft({ ...draft, module: { ...module, ...values } });
      const isNew = !module.id || !!draft.isNew;
      const readOnly = !isNew;
      const fileInputRef = useRef(null);
      const dirInputRef = useRef(null);
      const [assetBusy, setAssetBusy] = useState(false);
      const [assetError, setAssetError] = useState('');
      const needsAsset = isNew && module.kind === 'command' && !module.assetId;
      const templateNames = [
        ...new Set([
          ...(module.inputs || []),
          ...(module.outputs || []),
          ...Object.keys(module.params || {}),
        ]),
      ];

      useEffect(() => {
        const input = dirInputRef.current;
        if (input) {
          input.setAttribute('webkitdirectory', '');
          input.setAttribute('directory', '');
        }
      }, [module.kind]);

      const handleAssetFiles = async (fileList, kind) => {
        const files = Array.from(fileList || []);
        if (!files.length) return;
        setAssetBusy(true);
        setAssetError('');
        try {
          const totalSize = files.reduce((sum, file) => sum + file.size, 0);
          if (totalSize > 12 * 1024 * 1024) throw new Error(t('modules.assetTooLarge'));
          const first = files[0];
          const rootName =
            kind === 'directory'
              ? (first.webkitRelativePath || '').split('/')[0] || first.name
              : first.name;
          const payloadFiles = [];
          for (const file of files) {
            const parts = (file.webkitRelativePath || file.name).split('/');
            const relative =
              kind === 'directory' && parts.length > 1 ? parts.slice(1).join('/') : file.name;
            payloadFiles.push({ path: relative, data: await readFileAsBase64(file) });
          }
          const asset = await onUploadAsset({ kind, name: rootName, files: payloadFiles });
          if (!asset) throw new Error(t('modules.assetUploadFailed'));
          patch({
            assetId: asset.assetId,
            assetKind: asset.assetKind,
            assetName: asset.assetName,
            assetPath: asset.assetPath,
            assetFileCount: asset.assetFileCount,
          });
        } catch (error) {
          setAssetError(error && error.message ? error.message : String(error));
        } finally {
          setAssetBusy(false);
          if (fileInputRef.current) fileInputRef.current.value = '';
          if (dirInputRef.current) dirInputRef.current.value = '';
        }
      };
      return h(
        'div',
        { className: 'ath-page' },
        h(
          'div',
          { className: 'ath-editor-head' },
          h('h2', { className: 'ath-editor-title' }, readOnly ? t('moduleEditor.edit') : t('moduleEditor.new')),
          h('span', { className: 'ath-badge' }, tr(t, 'modules.versionLabel', { version: module.version || 1 })),
          h(
            'div',
            { className: 'ath-actions' },
            h('button', { type: 'button', className: 'ath-btn', onClick: onBack, disabled: saving }, t('action.back')),
            readOnly
              ? null
              : h(
                  'button',
                  {
                    type: 'button',
                    className: 'ath-btn ath-btn-primary',
                    onClick: onSave,
                    disabled: saving || assetBusy || needsAsset,
                    title: needsAsset ? t('modules.assetRequired') : undefined,
                  },
                  saving ? t('modules.saving') : t('modules.save'),
                ),
          ),
        ),
        errors.length
          ? h(
              'div',
              { className: 'ath-card', style: { borderColor: 'var(--ath-red)', marginBottom: 12 } },
              errors.map((error, index) => h('div', { className: 'ath-error', key: index }, `· ${error}`)),
            )
          : null,
        h(
          'div',
          { className: 'ath-editor' },
          h(
            'div',
            { className: 'ath-editor-main' },
            h(
              'fieldset',
              { className: 'ath-card ath-form', disabled: readOnly },
              readOnly
                ? h('div', { className: 'ath-hint', style: { marginBottom: 12 } }, t('modules.readonlyHint'))
                : null,
              module.id
                ? h(
                    'div',
                    { className: 'ath-field', style: { marginBottom: 12 } },
                    h('label', { className: 'ath-label' }, t('modules.id')),
                    h('div', { className: 'ath-readonly-value' }, h('code', { className: 'ath-mono' }, module.id)),
                  )
                : null,
              h(
                'div',
                { className: 'ath-field' },
                h('label', { className: 'ath-label' }, t('common.name')),
                h('input', {
                  className: 'ath-input',
                  type: 'text',
                  value: module.name,
                  placeholder: t('modules.placeholder.name'),
                  maxLength: 120,
                  onChange: (event) => patch({ name: event.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'ath-field', style: { marginTop: 12 } },
                h('label', { className: 'ath-label' }, t('common.description')),
                h('input', {
                  className: 'ath-input',
                  type: 'text',
                  value: module.description,
                  placeholder: t('modules.placeholder.description'),
                  maxLength: 300,
                  onChange: (event) => patch({ description: event.target.value }),
                }),
              ),
              h(
                'div',
                { className: 'ath-field', style: { marginTop: 12 } },
                h('label', { className: 'ath-label' }, t('modules.kind')),
                h(
                  'div',
                  { className: 'ath-readonly-value' },
                  h(
                    'span',
                    { className: 'ath-badge', 'data-kind': module.kind },
                    t(`modules.kind.${module.kind}`),
                  ),
                ),
              ),
              module.kind === 'command'
                ? h(
                    'div',
                    { className: 'ath-field', style: { marginTop: 12 } },
                    h('label', { className: 'ath-label' }, t('modules.environment')),
                    h(
                      'select',
                      {
                        className: 'ath-select',
                        value: module.environmentId || 'local',
                        onChange: (event) => patch({ environmentId: event.target.value }),
                      },
                      environments.length
                        ? environments.map((environment) =>
                            h('option', { key: environment.id, value: environment.id }, environmentLabel(t, environment)),
                          )
                        : h('option', { value: 'local' }, t('environment.local')),
                    ),
                    h(
                      'div',
                      { className: 'ath-hint' },
                      `${environmentHint(t, currentEnvironment)} ${t('modules.environmentHint')}`.trim(),
                    ),
                  )
                : null,
              module.kind === 'dataset'
                ? h(
                    'div',
                    { style: { marginTop: 12 } },
                    h(PortsEditor, {
                      t,
                      label: t('modules.outputs'),
                      ports: module.outputs || [],
                      types: module.outputTypes || {},
                      onChange: (outputs, _required, outputTypes) => patch({ outputs, outputTypes }),
                    }),
                    h('div', { className: 'ath-hint', style: { marginTop: 4 } }, t('modules.datasetPortsHint')),
                  )
                : h(
                    'div',
                    { className: 'ath-grid-2', style: { marginTop: 12 } },
                    h(PortsEditor, {
                      t,
                      label: t('modules.inputs'),
                      ports: module.inputs || [],
                      types: module.inputTypes || {},
                      requiredPorts: module.requiredInputs || [],
                      requiredMode: true,
                      onChange: (inputs, requiredInputs, inputTypes) =>
                        patch({ inputs, requiredInputs, inputTypes }),
                    }),
                    h(PortsEditor, {
                      t,
                      label: t('modules.outputs'),
                      ports: module.outputs || [],
                      types: module.outputTypes || {},
                      onChange: (outputs, _required, outputTypes) => patch({ outputs, outputTypes }),
                    }),
                  ),
              module.kind === 'dataset'
                ? null
                : h('div', { className: 'ath-hint', style: { marginTop: 4 } }, t('modules.portsHint')),
              module.kind === 'graph'
                ? h(
                    'div',
                    { className: 'ath-field', style: { marginTop: 12 } },
                    h('label', { className: 'ath-label' }, t('modules.graphRef')),
                    h(
                      'select',
                      {
                        className: 'ath-select',
                        value: module.graphId,
                        onChange: (event) => patch({ graphId: event.target.value }),
                      },
                      h('option', { value: '' }, t('modules.graphRef')),
                      (data.graphs || []).map((graph) => h('option', { key: graph.id, value: graph.id }, graph.name)),
                    ),
                    h(
                      'div',
                      { className: 'ath-hint' },
                      (data.graphs || []).length ? t('modules.graphRefHint') : t('modules.noGraphs'),
                    ),
                  )
                : module.kind === 'dataset'
                  ? h(
                      'div',
                      null,
                      h(
                        'div',
                        { className: 'ath-field', style: { marginTop: 12 } },
                        h('label', { className: 'ath-label' }, t('modules.datasetUri')),
                        h('input', {
                          className: 'ath-input ath-mono',
                          type: 'text',
                          value: module.datasetUri || '',
                          placeholder: 'datasets/demo.jsonl',
                          maxLength: 500,
                          onChange: (event) => patch({ datasetUri: event.target.value }),
                        }),
                        h('div', { className: 'ath-hint' }, t('modules.datasetUriHint')),
                      ),
                      h(
                        'div',
                        { className: 'ath-field', style: { marginTop: 12 } },
                        h('label', { className: 'ath-label' }, t('modules.datasetFormat')),
                        h('input', {
                          className: 'ath-input ath-mono',
                          type: 'text',
                          value: module.datasetFormat || '',
                          placeholder: 'jsonl',
                          maxLength: 40,
                          onChange: (event) => patch({ datasetFormat: event.target.value }),
                        }),
                        h('div', { className: 'ath-hint' }, t('modules.datasetFormatHint')),
                      ),
                    )
                  : h(
                    'div',
                    null,
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 12 } },
                      h('label', { className: 'ath-label' }, t('modules.assetTitle')),
                      module.assetId
                        ? h(
                            'div',
                            { className: 'ath-asset-chip' },
                            h('span', { className: 'ath-badge' }, t(`modules.assetKind.${module.assetKind}`)),
                            h('span', { className: 'ath-mono' }, module.assetName || module.assetId),
                            module.assetFileCount
                              ? h('span', { className: 'ath-hint' }, tr(t, 'modules.assetFiles', { n: module.assetFileCount }))
                              : null,
                          )
                        : h(
                            'div',
                            { className: 'ath-hint' },
                            needsAsset ? t('modules.assetRequired') : t('modules.assetOptional'),
                          ),
                      h(
                        'div',
                        { className: 'ath-actions', style: { marginTop: 8 } },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'ath-btn ath-btn-ghost',
                            disabled: assetBusy,
                            onClick: () => {
                              if (fileInputRef.current) fileInputRef.current.click();
                            },
                          },
                          assetBusy ? t('modules.assetUploading') : t('modules.chooseFile'),
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'ath-btn ath-btn-ghost',
                            disabled: assetBusy,
                            onClick: () => {
                              if (dirInputRef.current) dirInputRef.current.click();
                            },
                          },
                          t('modules.chooseDir'),
                        ),
                        module.assetId
                          ? h(
                              'button',
                              {
                                type: 'button',
                                className: 'ath-btn ath-btn-ghost ath-btn-danger',
                                disabled: assetBusy,
                                onClick: () =>
                                  patch({
                                    assetId: '',
                                    assetKind: '',
                                    assetName: '',
                                    assetPath: '',
                                    assetFileCount: 0,
                                  }),
                              },
                              t('modules.clearAsset'),
                            )
                          : null,
                      ),
                      h('input', {
                        ref: fileInputRef,
                        type: 'file',
                        style: { display: 'none' },
                        onChange: (event) => void handleAssetFiles(event.target.files, 'file'),
                      }),
                      h('input', {
                        ref: dirInputRef,
                        type: 'file',
                        multiple: true,
                        style: { display: 'none' },
                        onChange: (event) => void handleAssetFiles(event.target.files, 'directory'),
                      }),
                      module.assetPath ? h('div', { className: 'ath-hint ath-mono' }, module.assetPath) : null,
                      h('div', { className: 'ath-hint' }, t('modules.assetHint')),
                      assetError ? h('div', { className: 'ath-error' }, assetError) : null,
                    ),
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 12 } },
                      h('label', { className: 'ath-label' }, t('modules.command')),
                      h('textarea', {
                        className: 'ath-textarea',
                        rows: 7,
                        value: module.command,
                        placeholder: t('modules.placeholder.command'),
                        spellCheck: false,
                        onChange: (event) => patch({ command: event.target.value }),
                      }),
                      h('div', { className: 'ath-hint' }, t('modules.commandHint')),
                      h(
                        'div',
                        { className: 'ath-template-refs' },
                        h('span', { className: 'ath-hint' }, t('modules.templateRefs')),
                        templateNames.length
                          ? templateNames.map((name) =>
                              h('code', { key: name, className: 'ath-template-ref' }, `@@${name}@@`),
                            )
                          : h('span', { className: 'ath-hint' }, t('modules.templateNoRefs')),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'ath-field', style: { marginTop: 12 } },
                      h('label', { className: 'ath-label' }, t('modules.timeout')),
                      h('input', {
                        className: 'ath-input',
                        type: 'number',
                        min: 1,
                        max: 86400,
                        value: module.timeoutSec,
                        onChange: (event) => patch({ timeoutSec: Number(event.target.value) || 1 }),
                      }),
                    ),
                  ),
              module.kind === 'dataset'
                ? null
                : h(
                    'div',
                    {
                      className: 'ath-field',
                      style: {
                        marginTop: 16,
                        paddingTop: 12,
                        borderTop: '1px solid var(--dsw-alias-border-l1)',
                      },
                    },
                    h(
                      'div',
                      { className: 'ath-row' },
                      h('label', { className: 'ath-label' }, t('modules.params')),
                      h('span', { className: 'ath-hint', style: { marginLeft: 'auto' } }, t('modules.paramsHint')),
                    ),
                    h(ParamsEditor, {
                      key: module.id || 'new',
                      t,
                      value: module.params,
                      types: module.paramTypes || {},
                      onChange: (params, paramTypes) => patch({ params, paramTypes }),
                    }),
                    h('div', { className: 'ath-hint', style: { marginTop: 4 } }, t('modules.paramsDefaultHint')),
                  ),
            ),
          ),
          h(
            'div',
            { className: 'ath-editor-side' },
            h(
              'div',
              { className: 'ath-card' },
              h('h4', { className: 'ath-section-title' }, t('modules.version')),
              h(
                'div',
                { className: 'ath-stat-row' },
                h('span', { className: 'ath-badge' }, tr(t, 'modules.versionLabel', { version: module.version || 1 })),
                module.versionCount
                  ? h('span', { className: 'ath-hint' }, tr(t, 'modules.versionHistory', { n: module.versionCount }))
                  : null,
              ),
              h('div', { className: 'ath-hint', style: { marginTop: 6 } }, tr(t, 'modules.versionHint', { version: module.version || 1 })),
            ),
            module.kind === 'command'
              ? h(
                  'div',
                  { className: 'ath-card' },
                  h('h4', { className: 'ath-section-title' }, t('modules.envTitle')),
                  h('div', { className: 'ath-hint' }, t('modules.envHint')),
                )
              : null,
            h(
              'div',
              { className: 'ath-card' },
              h('h4', { className: 'ath-section-title' }, t('modules.usedBy')),
              (() => {
                const usage = (data.modules || []).find((item) => item.id === module.id);
                const usedBy = usage ? usage.usedBy || [] : [];
                return usedBy.length
                  ? h(
                      'div',
                      { className: 'ath-chips' },
                      usedBy.map((graph) => h('span', { className: 'ath-badge', key: graph.id }, graph.name)),
                    )
                  : h('div', { className: 'ath-hint' }, t('modules.notUsed'));
              })(),
              h('div', { className: 'ath-hint', style: { marginTop: 8 } }, t('modules.deleteHint')),
            ),
          ),
        ),
      );
    }

// ---- client/src/90-panel.js ----
    // ---------------------------------------------------------- 主面板

    const DEMO_GRAPH_NAME = 'Aether 示例 · 八色节点';
    const DEMO_FLAG = 'aether.demo.v2';

    function AetherPanel({ t: hostT }) {
      const [data, setData] = useState(null);
      const [dataRevision, setDataRevision] = useState(0);
      const [phase, setPhase] = useState('loading');
      const [loadError, setLoadError] = useState('');
      const [language, setLanguage] = useState(() => {
        try {
          const stored = localStorage.getItem(LANGUAGE_KEY);
          return stored === 'zh' || stored === 'en' ? stored : 'auto';
        } catch {
          return 'auto';
        }
      });
      const dictionary = language === 'zh' ? ZH : language === 'en' ? EN : null;
      const t = useCallback(
        (key) => {
          if (dictionary && Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key];
          return hostT(key);
        },
        [dictionary, hostT],
      );
      const [tab, setTab] = useState(() => {
        try {
          const stored = localStorage.getItem(TAB_KEY);
          return stored === 'runs' || stored === 'experiments' || stored === 'modules' ? stored : 'runs';
        } catch {
          return 'runs';
        }
      });
      const [filter, setFilter] = useState('all');
      const [runId, setRunId] = useState('');
      const [runDetail, setRunDetail] = useState(null);
      const [submitOpen, setSubmitOpen] = useState(false);
      const [submitDraft, setSubmitDraft] = useState(null);
      const [submitting, setSubmitting] = useState(false);
      const [logView, setLogView] = useState(null);
      const [outputView, setOutputView] = useState(null);
      const [editorTabs, setEditorTabs] = useState([]);
      const [activeEditorKey, setActiveEditorKey] = useState('');
      const editorKeySeq = useRef(0);
      const editorTabsRef = useRef(editorTabs);
      editorTabsRef.current = editorTabs;
      const activeEditor = editorTabs.find((entry) => entry.key === activeEditorKey) || null;
      const graphDraft = activeEditor ? activeEditor.draft : null;
      const [graphErrors, setGraphErrors] = useState([]);
      const [graphSaving, setGraphSaving] = useState(false);
      const [demoSaving, setDemoSaving] = useState(false);
      const demoAttemptedRef = useRef(false);
      const [moduleDraft, setModuleDraft] = useState(null);
      const [newModuleOpen, setNewModuleOpen] = useState(false);
      const [newResourceBusy, setNewResourceBusy] = useState(false);
      const [newResourceError, setNewResourceError] = useState('');
      const [workspaceOpen, setWorkspaceOpen] = useState(false);
      const [workspaceBusy, setWorkspaceBusy] = useState(false);
      const [moduleErrors, setModuleErrors] = useState([]);
      const [moduleSaving, setModuleSaving] = useState(false);
      const [confirm, setConfirm] = useState(null);
      const [confirmBusy, setConfirmBusy] = useState(false);
      const [toasts, setToasts] = useState([]);
      const toastTimers = useRef(new Set());

      useEffect(() => {
        try {
          localStorage.setItem(TAB_KEY, tab);
        } catch {
          // 记住页签是尽力而为。
        }
      }, [tab]);

      useEffect(() => {
        try {
          localStorage.setItem(LANGUAGE_KEY, language);
        } catch {
          // 记住插件语言是尽力而为。
        }
      }, [language]);

      useEffect(
        () => () => {
          for (const timer of toastTimers.current) window.clearTimeout(timer);
          toastTimers.current.clear();
        },
        [],
      );

      const pushToast = useCallback((message, kind = 'success') => {
        const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setToasts((current) => [...current, { id, message, kind }]);
        const timer = window.setTimeout(() => {
          setToasts((current) => current.filter((toast) => toast.id !== id));
          toastTimers.current.delete(timer);
        }, 4200);
        toastTimers.current.add(timer);
      }, []);

      const fail = useCallback(
        (error) => pushToast(tr(t, 'toast.failed', { message: error && error.message ? error.message : String(error) }), 'error'),
        [pushToast, t],
      );

      const request = useCallback(
        async (path, options = {}) => {
          const init = {
            cache: 'no-store',
            credentials: 'same-origin',
            method: options.method || 'GET',
            headers: {},
          };
          if (options.body !== undefined) {
            init.body = JSON.stringify(options.body);
            init.headers['content-type'] = 'application/json';
          }
          const response = await fetch(`${API}${path}`, init);
          const payload = await response.json().catch(() => ({}));
          if (!response.ok || payload.ok === false) {
            const error = new Error(payload.error || `HTTP ${response.status}`);
            error.status = response.status;
            throw error;
          }
          return payload;
        },
        [],
      );

      const stateSeqRef = useRef(0);
      const runSeqRef = useRef(0);
      // 自动选择时碰到已经不存在的实例，先记住，等列表刷新后再换下一个，避免反复请求同一个 id。
      const missingRunIdsRef = useRef(new Set());

      const loadRun = useCallback(
        async (id) => {
          const seq = (runSeqRef.current += 1);
          const payload = await request(`/experiments?id=${encodeURIComponent(id)}`);
          // 点得很快时只显示最后一次打开的运行。
          if (runSeqRef.current === seq) setRunDetail(payload.experiment);
          return payload.experiment;
        },
        [request],
      );

      const loadState = useCallback(
        async (silent = false) => {
          const seq = (stateSeqRef.current += 1);
          if (!silent) setPhase('loading');
          try {
            const next = await request('/state');
            // 慢请求晚回来时，不要覆盖更新的状态。
            if (stateSeqRef.current !== seq) return null;
            setData(next);
            setDataRevision((value) => value + 1);
            const present = new Set((next.experiments || []).map((run) => run.id));
            for (const id of missingRunIdsRef.current) {
              if (!present.has(id)) missingRunIdsRef.current.delete(id);
            }
            setPhase('ready');
            setLoadError('');
            return next;
          } catch (error) {
            if (stateSeqRef.current === seq && !silent) {
              setLoadError(error && error.message ? error.message : String(error));
              setPhase('error');
            }
            return null;
          }
        },
        [request],
      );

      const refresh = useCallback(
        async (silent = true) => {
          const next = await loadState(silent);
          if (!next) return null;
          if (runId) {
            try {
              await loadRun(runId);
            } catch (error) {
              if (error && error.status === 404) {
                // 选中的实例已经不在了：清掉选中，让自动选择重新挑一个。
                setRunId((current) => (current === runId ? '' : current));
              }
              setRunDetail(null);
            }
          }
          return next;
        },
        [loadState, loadRun, runId],
      );

      useEffect(() => {
        void loadState(false);
      }, [loadState]);

      const openRun = useCallback(
        async (id) => {
          setRunId(id);
          setRunDetail(null);
          try {
            await loadRun(id);
          } catch (error) {
            if (error && error.status === 404) {
              // 实例已不存在：放开选中，让自动选择去挑剩下的实例。
              missingRunIdsRef.current.add(id);
              setRunId((current) => (current === id ? '' : current));
              setRunDetail((current) => (current && current.id === id ? null : current));
              return;
            }
            fail(error);
          }
        },
        [fail, loadRun],
      );

      const firstRunId = data && data.experiments && data.experiments.length ? data.experiments[0].id : '';
      useEffect(() => {
        if (tab !== 'runs' || runId || !firstRunId) return;
        if (missingRunIdsRef.current.has(firstRunId)) return;
        void openRun(firstRunId);
      }, [tab, runId, firstRunId, openRun]);

      const hasRunning =
        Boolean(data && (data.experiments || []).some((run) => run.status === 'running')) ||
        Boolean(runDetail && runDetail.status === 'running');

      useEffect(() => {
        if (!hasRunning) return undefined;
        const timer = window.setInterval(() => {
          void refresh(true);
        }, 2000);
        return () => window.clearInterval(timer);
      }, [hasRunning, refresh]);

      const openSubmitDraft = () => {
        if (!graphDraft || !graphDraft.graph || !graphDraft.graph.nodes.length) {
          pushToast(t('experiments.noNodesToSubmit'), 'error');
          return;
        }
        setSubmitDraft(clone(graphDraft.graph));
        setSubmitOpen(true);
      };

      const submitExperiment = async (values) => {
        setSubmitting(true);
        try {
          await request('/experiments', { method: 'POST', body: values });
          setSubmitOpen(false);
          setSubmitDraft(null);
          pushToast(t('toast.submitted'));
          await loadState(true);
        } catch (error) {
          fail(error);
        } finally {
          setSubmitting(false);
        }
      };

      const cancelRun = (run) => {
        setConfirm({
          title: t('confirm.cancelRun.title'),
          body: t('confirm.cancelRun.body'),
          confirmLabel: t('experiments.cancel'),
          onConfirm: async () => {
            try {
              await request('/experiments/cancel', { method: 'POST', body: { id: run.id } });
              pushToast(t('toast.cancelled'));
              await refresh(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      // 稳定引用：编辑器把它挂在跟随指针的 effect 依赖里，每次渲染都换函数会让监听反复重建。
      const updateActiveDraft = useCallback(
        (next) => {
          setEditorTabs((tabs) =>
            tabs.map((entry) =>
              entry.key === activeEditorKey
                ? { ...entry, draft: typeof next === 'function' ? next(entry.draft) : next }
                : entry,
            ),
          );
        },
        [activeEditorKey],
      );

      const persistEditorState = (key, patch) => {
        setEditorTabs((tabs) =>
          tabs.map((entry) =>
            entry.key === key ? { ...entry, draft: { ...entry.draft, ...patch } } : entry,
          ),
        );
      };

      const openEditorTab = (graph, options = {}) => {
        if (graph.id) {
          const existing = editorTabsRef.current.find((entry) => entry.draft.graph.id === graph.id);
          if (existing) {
            setActiveEditorKey(existing.key);
            setGraphErrors([]);
            setTab('experiments');
            return;
          }
        }
        const key = `editor-${++editorKeySeq.current}`;
        const draft = { graph: clone(graph), isCopy: Boolean(options.isCopy) };
        setEditorTabs((tabs) => [...tabs, { key, draft, baseline: JSON.stringify(draft.graph) }]);
        setActiveEditorKey(key);
        setGraphErrors([]);
        setTab('experiments');
      };

      const removeTabsForGraph = (graphId) => {
        const tabs = editorTabsRef.current;
        const active = tabs.find((entry) => entry.key === activeEditorKey);
        const next = tabs.filter((entry) => entry.draft.graph.id !== graphId);
        setEditorTabs(next);
        if (active && active.draft.graph.id === graphId) {
          setActiveEditorKey(next.length ? next[next.length - 1].key : '');
        }
      };

      const closeEditorTab = (key) => {
        const tab = editorTabsRef.current.find((entry) => entry.key === key);
        if (!tab) return;
        const doClose = () => {
          const tabs = editorTabsRef.current;
          const index = tabs.findIndex((entry) => entry.key === key);
          const next = tabs.filter((entry) => entry.key !== key);
          setEditorTabs(next);
          setGraphErrors([]);
          if (activeEditorKey === key) {
            const replacement = next[index] || next[index - 1] || next[next.length - 1];
            setActiveEditorKey(replacement ? replacement.key : '');
          }
        };
        const dirty = JSON.stringify(tab.draft.graph) !== tab.baseline;
        if (!dirty) {
          doClose();
          return;
        }
        setConfirm({
          title: t('confirm.closeTab.title'),
          body: tr(t, 'confirm.closeTab.body', { name: tab.draft.graph.name || t('graphEditor.new') }),
          confirmLabel: t('action.close'),
          onConfirm: () => doClose(),
        });
      };

      const copyRun = async (run) => {
        try {
          let graph = null;
          if (run.graphId) {
            try {
              const payload = await request(`/graphs?id=${encodeURIComponent(run.graphId)}`);
              graph = clone(payload.graph);
            } catch {
              graph = null;
            }
          }
          if (!graph) {
            const ids = new Map((run.nodes || []).map((node, index) => [node.path, `copy-${index + 1}`]));
            graph = {
              id: '',
              name: run.graphName || run.name || '',
              description: '',
              layout: run.layout === 'horizontal' ? 'horizontal' : 'vertical',
              nodes: (run.nodes || []).map((node) => ({
                id: ids.get(node.path),
                moduleId: node.moduleId,
                role: node.role || '',
                label: node.label || '',
                params: { ...(node.params || {}) },
                x: null,
                y: null,
              })),
              edges: (run.edges || []).map((edge, index) => ({
                id: `copy-edge-${index + 1}`,
                from: ids.get(edge.from),
                to: ids.get(edge.to),
                fromPort: edge.fromPort || '',
                toPort: edge.toPort || '',
              })),
            };
          }
          graph.id = '';
          delete graph.createdAt;
          delete graph.updatedAt;
          graph.name = uniqueExperimentName(
            graph.name || run.graphName || run.name,
            (data && data.graphs) || [],
            t('graphs.copySuffix'),
          );
          graph.layout = graph.layout === 'horizontal' ? 'horizontal' : 'vertical';
          openEditorTab(graph, { isCopy: true });
          pushToast(t('experiments.copyOpened'));
        } catch (error) {
          fail(error);
        }
      };

      const rerun = async (run) => {
        try {
          const payload = await request('/experiments/rerun', { method: 'POST', body: { id: run.id } });
          pushToast(t('toast.rerun'));
          await loadState(true);
          setRunId(payload.experiment.id);
          setRunDetail(payload.experiment);
        } catch (error) {
          fail(error);
        }
      };

      const deleteRun = (run) => {
        setConfirm({
          title: t('confirm.deleteRun.title'),
          body: tr(t, 'confirm.deleteRun.body', { name: run.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/experiments?id=${encodeURIComponent(run.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              // 先刷新列表再清选中，避免自动选择用旧列表把已删除的实例又打开一次。
              await loadState(true);
              if (runId === run.id) {
                setRunId('');
                setRunDetail(null);
              }
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const openWorkspace = async () => {
        try {
          await request('/workspace/open', { method: 'POST', body: {} });
          pushToast(t('toast.opened'));
        } catch (error) {
          fail(error);
        }
      };

      const resetWorkspaceView = () => {
        setEditorTabs([]);
        setActiveEditorKey('');
        setModuleDraft(null);
        setRunId('');
        setRunDetail(null);
        setLogView(null);
        setOutputView(null);
        setTab('runs');
      };

      const changeWorkspace = async (pathValue) => {
        setWorkspaceBusy(true);
        try {
          const payload = await request('/workspace', {
            method: 'POST',
            body: { path: pathValue },
          });
          // 先换上目标工作区的数据再重置视图，否则自动选择会拿旧工作区的实例 id 去请求。
          const next = await loadState(true);
          if (next) resetWorkspaceView();
          setWorkspaceOpen(false);
          pushToast(payload.copied ? t('workspace.copied') : t('workspace.switched'));
        } catch (error) {
          fail(error);
        } finally {
          setWorkspaceBusy(false);
        }
      };

      const exportWorkspace = () => {
        const anchor = document.createElement('a');
        anchor.href = `${API}/workspace/export`;
        anchor.download = '';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      };

      const importWorkspace = (bundle) => {
        setConfirm({
          title: t('confirm.importWorkspace.title'),
          body: t('confirm.importWorkspace.body'),
          confirmLabel: t('workspace.import'),
          onConfirm: async () => {
            try {
              const payload = await request('/workspace/import', {
                method: 'POST',
                body: { bundle },
              });
              const next = await loadState(true);
              if (next) resetWorkspaceView();
              setWorkspaceOpen(false);
              pushToast(
                tr(t, 'workspace.imported', {
                  modules: payload.modules,
                  graphs: payload.graphs,
                }),
              );
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const openRunFolder = async (run) => {
        try {
          await request('/experiments/open', { method: 'POST', body: { id: run.id } });
          pushToast(t('toast.opened'));
        } catch (error) {
          fail(error);
        }
      };

      const openSubgraph = async (graphId) => {
        if (!graphId) return;
        try {
          const payload = await request(`/graphs?id=${encodeURIComponent(graphId)}`);
          openEditorTab(payload.graph);
        } catch (error) {
          fail(error);
        }
      };

      const startGraph = async (graphId) => {
        setGraphErrors([]);
        if (graphId) {
          try {
            const payload = await request(`/graphs?id=${encodeURIComponent(graphId)}`);
            openEditorTab(payload.graph);
          } catch (error) {
            fail(error);
          }
        } else {
          openEditorTab({ id: '', name: '', description: '', layout: readLayoutPreference(), nodes: [], edges: [] });
        }
      };

      const seedDemoExperiment = async () => {
        if (demoSaving) return;
        setDemoSaving(true);
        // localStorage 可能被禁用（隐私模式、存储配额等），标记写失败不应让已创建好的示例报错。
        const markDemoDone = () => {
          try {
            localStorage.setItem(DEMO_FLAG, 'done');
          } catch {
            // 标记失败只影响下次是否自动创建，当前示例已经可用。
          }
        };
        const clearDemoFlag = () => {
          try {
            localStorage.removeItem(DEMO_FLAG);
          } catch {
            // 同上。
          }
        };
        const usedModuleNames = new Set((data && data.modules ? data.modules : []).map((module) => module.name.toLowerCase()));
        const usedGraphNames = new Set((data && data.graphs ? data.graphs : []).map((graph) => graph.name.toLowerCase()));
        const unique = (base, used) => {
          const stem = String(base || '示例');
          let name = stem;
          let index = 2;
          while (used.has(name.toLowerCase())) {
            name = `${stem} ${index}`;
            index += 1;
          }
          used.add(name.toLowerCase());
          return name;
        };
        const createCommand = async (base, inputs, outputs, requiredInputs = []) =>
          (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: unique(base, usedModuleNames),
                  kind: 'command',
                  command: "node -e \"console.log('aether demo')\"",
                  inputs,
                  inputTypes: Object.fromEntries(inputs.map((port) => [port, 'file'])),
                  requiredInputs,
                  outputs,
                  outputTypes: Object.fromEntries(outputs.map((port) => [port, 'file'])),
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;
        try {
          const clean = await createCommand('示例 · 数据清洗', ['rows'], ['clean'], ['rows']);
          const report = await createCommand('示例 · 生成报告', ['result'], ['report'], ['result']);
          const inner = await createCommand('示例 · 子图内部步骤', ['rows'], ['result'], []);
          const decor = await createCommand('示例 · 角色展示', [], []);
          const existingDataset = (data && data.modules ? data.modules : []).find(
            (module) =>
              module.kind === 'dataset' &&
              (module.outputs || []).some((port) => module.outputTypes && module.outputTypes[port] === 'file'),
          );
          let dataset = existingDataset || null;
          let datasetPort = existingDataset
            ? (existingDataset.outputs || []).find(
                (port) => existingDataset.outputTypes && existingDataset.outputTypes[port] === 'file',
              ) || existingDataset.outputs[0]
            : 'rows';
          if (!dataset) {
            dataset = (
              await request('/modules', {
                method: 'POST',
                body: {
                  create: true,
                  module: {
                    name: unique('示例 · 样本数据', usedModuleNames),
                    kind: 'dataset',
                    datasetUri: 'datasets/aether-style-demo.jsonl',
                    datasetFormat: 'jsonl',
                    inputs: [],
                    outputs: ['rows'],
                    outputTypes: { rows: 'file' },
                    params: {},
                    paramTypes: {},
                    environmentId: 'local',
                  },
                },
              })
            ).module;
          }
          const childGraph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                asSubgraph: true,
                graph: {
                  name: unique('示例 · 子图定义', usedGraphNames),
                  layout: readLayoutPreference(),
                  nodes: [{ id: 'inner', moduleId: inner.id, x: null, y: null, width: 0, height: 0 }],
                  edges: [],
                },
              },
            })
          ).graph;
          const pipeline = (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: unique('示例 · 处理子图', usedModuleNames),
                  kind: 'graph',
                  graphId: childGraph.id,
                  inputs: ['rows'],
                  inputTypes: { rows: 'file' },
                  requiredInputs: ['rows'],
                  outputs: ['result'],
                  outputTypes: { result: 'file' },
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;
          const graph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                graph: {
                  name: unique(DEMO_GRAPH_NAME, usedGraphNames),
                  description: 'Aether 节点类型示例：覆盖输入、处理、校验、转换、聚合、输出、通知、子图八种角色与颜色',
                  layout: readLayoutPreference(),
                  nodes: [
                    { id: 'source', moduleId: dataset.id, role: 'input', x: null, y: null, width: 0, height: 0 },
                    { id: 'clean', moduleId: clean.id, role: 'process', x: null, y: null, width: 0, height: 0 },
                    { id: 'pipeline', moduleId: pipeline.id, role: 'subgraph', x: null, y: null, width: 0, height: 0 },
                    { id: 'report', moduleId: report.id, role: 'output', x: null, y: null, width: 0, height: 0 },
                    { id: 'validate', moduleId: decor.id, role: 'validate', x: null, y: null, width: 0, height: 0 },
                    { id: 'transform', moduleId: decor.id, role: 'transform', x: null, y: null, width: 0, height: 0 },
                    { id: 'aggregate', moduleId: decor.id, role: 'aggregate', x: null, y: null, width: 0, height: 0 },
                    { id: 'notify', moduleId: decor.id, role: 'notify', x: null, y: null, width: 0, height: 0 },
                  ],
                  edges: [
                    { id: 'e-source-clean', from: 'source', to: 'clean', fromPort: datasetPort, toPort: 'rows' },
                    { id: 'e-clean-pipeline', from: 'clean', to: 'pipeline', fromPort: 'clean', toPort: 'rows' },
                    { id: 'e-pipeline-report', from: 'pipeline', to: 'report', fromPort: 'result', toPort: 'result' },
                  ],
                },
              },
            })
          ).graph;
          markDemoDone();
          await loadState(true);
          openEditorTab(graph);
          pushToast(t('toast.demoCreated'));
        } catch (error) {
          clearDemoFlag();
          fail(error);
        } finally {
          setDemoSaving(false);
        }
      };

      useEffect(() => {
        if (!data || phase !== 'ready' || tab !== 'experiments' || demoAttemptedRef.current) return;
        try {
          if (localStorage.getItem(DEMO_FLAG) === 'done') return;
        } catch {
          return;
        }
        if ((data.graphs || []).some((graph) => graph.name === DEMO_GRAPH_NAME)) {
          try {
            localStorage.setItem(DEMO_FLAG, 'done');
          } catch {
            // Ignore storage failures; the existing demo is enough.
          }
          return;
        }
        demoAttemptedRef.current = true;
        void seedDemoExperiment();
      }, [data, phase, tab]);

      const saveGraph = async (options = {}) => {
        if (!graphDraft) return;
        const asNew = Boolean(options.asNew);
        const key = activeEditorKey;
        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const source = graphDraft.graph;
          const target = asNew
            ? {
                ...clone(source),
                id: '',
                name: uniqueExperimentName(
                  String(source.name || '').trim() || t('graphEditor.new'),
                  (data && data.graphs) || [],
                  t('graphs.copySuffix'),
                ),
              }
            : source;
          const asSubgraph = Boolean(
            target.id && (data && data.graphs ? data.graphs : []).find((graph) => graph.id === target.id)?.isSubgraph,
          );
          const check = await request('/graphs/validate', {
            method: 'POST',
            body: { graph: target, asSubgraph },
          });
          if (check.errors && check.errors.length) {
            setGraphErrors(check.errors);
            return;
          }
          const payload = await request('/graphs', {
            method: 'POST',
            body: { graph: target, asSubgraph },
          });
          const saved = payload.graph || target;
          const sourceSnapshot = JSON.stringify(source);
          setEditorTabs((tabs) =>
            tabs.map((entry) => {
              if (entry.key !== key) return entry;
              if (!asNew && JSON.stringify(entry.draft.graph) !== sourceSnapshot) {
                // 保存期间又编辑了画布：保留新改动，只把基线更新成已保存的版本。
                return { ...entry, baseline: JSON.stringify(saved) };
              }
              return {
                ...entry,
                draft: { ...entry.draft, graph: clone(saved), isCopy: false },
                baseline: JSON.stringify(saved),
              };
            }),
          );
          setGraphErrors([]);
          pushToast(asNew ? tr(t, 'toast.savedAs', { name: saved.name }) : t('toast.saved'));
          await loadState(true);
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
        } finally {
          setGraphSaving(false);
        }
      };

      const replaceGraphForKey = (key, nextGraph) => {
        setEditorTabs((tabs) =>
          tabs.map((entry) =>
            entry.key === key ? { ...entry, draft: { ...entry.draft, graph: clone(nextGraph) } } : entry,
          ),
        );
      };

      const mergeIntoSubgraph = async (nodeIds) => {
        if (!graphDraft || !Array.isArray(nodeIds) || !nodeIds.length) return null;
        const key = activeEditorKey;
        const source = graphDraft.graph;
        const selected = new Set(nodeIds);
        const selectedNodes = source.nodes.filter((node) => selected.has(node.id));
        if (!selectedNodes.length) return null;
        const moduleById = new Map(((data && data.modules) || []).map((module) => [module.id, module]));
        const portOf = (module, port, side) => {
          const ports = side === 'input' ? module && module.inputs : module && module.outputs;
          if (port && Array.isArray(ports) && ports.includes(port)) return port;
          return Array.isArray(ports) && ports.length ? ports[0] : '';
        };

        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const internalEdges = source.edges
            .filter((edge) => selected.has(edge.from) && selected.has(edge.to))
            .map((edge) => clone(edge));
          const incoming = source.edges.filter((edge) => !selected.has(edge.from) && selected.has(edge.to));
          const outgoing = source.edges.filter((edge) => selected.has(edge.from) && !selected.has(edge.to));
          const incomingSpecs = incoming.map((edge) => {
            const target = selectedNodes.find((node) => node.id === edge.to);
            const module = target ? moduleById.get(target.moduleId) : null;
            const port = portOf(module, edge.toPort, 'input');
            return {
              edge,
              node: target,
              port,
              type: (module && module.inputTypes && module.inputTypes[port]) || 'string',
              required: Boolean(module && Array.isArray(module.requiredInputs) && module.requiredInputs.includes(port)),
            };
          });
          const outgoingSpecs = outgoing.map((edge) => {
            const origin = selectedNodes.find((node) => node.id === edge.from);
            const module = origin ? moduleById.get(origin.moduleId) : null;
            const port = portOf(module, edge.fromPort, 'output');
            return {
              edge,
              node: origin,
              port,
              type: (module && module.outputTypes && module.outputTypes[port]) || 'string',
            };
          });

          const usedExposureNames = new Set();
          const exposureName = (base) => {
            const candidate = uniquePortName(base, [...usedExposureNames]);
            usedExposureNames.add(candidate.toLowerCase());
            return candidate;
          };
          const inputExposures = [];
          const outputExposures = [];
          const inputExposureByNodePort = new Map();
          const outputExposureByNodePort = new Map();
          for (const spec of incomingSpecs) {
            if (!spec.node || !spec.port) continue;
            const key = `${spec.node.id}|${spec.port}`;
            let exposure = inputExposureByNodePort.get(key);
            if (!exposure) {
              exposure = {
                name: exposureName(spec.port),
                nodeId: spec.node.id,
                port: spec.port,
                type: spec.type,
                required: spec.required,
              };
              inputExposureByNodePort.set(key, exposure);
              inputExposures.push(exposure);
            }
            spec.exposure = exposure;
          }
          for (const spec of outgoingSpecs) {
            if (!spec.node || !spec.port) continue;
            const key = `${spec.node.id}|${spec.port}`;
            let exposure = outputExposureByNodePort.get(key);
            if (!exposure) {
              exposure = {
                name: exposureName(spec.port),
                nodeId: spec.node.id,
                port: spec.port,
                type: spec.type,
                required: false,
              };
              outputExposureByNodePort.set(key, exposure);
              outputExposures.push(exposure);
            }
            spec.exposure = exposure;
          }
          // 父图已经把这些选中节点的端口暴露成了自己的端口；合并后要让新子图也暴露同名端口，
          // 否则父图的 exposedInputs/exposedOutputs 会指向已经不存在的节点。
          const keepParentExposure = (list, side, byNodePort, exposures) => {
            for (const item of list || []) {
              if (!selected.has(item.nodeId) || !item.port) continue;
              const node = selectedNodes.find((candidate) => candidate.id === item.nodeId);
              const module = node ? moduleById.get(node.moduleId) : null;
              const ports = side === 'input' ? module && module.inputs : module && module.outputs;
              if (!Array.isArray(ports) || !ports.includes(item.port)) continue;
              const key = `${item.nodeId}|${item.port}`;
              if (byNodePort.has(key)) continue;
              const exposure = {
                name: exposureName(item.port),
                nodeId: item.nodeId,
                port: item.port,
                type:
                  side === 'input'
                    ? (module.inputTypes && module.inputTypes[item.port]) || item.type || 'string'
                    : (module.outputTypes && module.outputTypes[item.port]) || item.type || 'string',
                required:
                  side === 'input' &&
                  Boolean(item.required || (module.requiredInputs || []).includes(item.port)),
              };
              byNodePort.set(key, exposure);
              exposures.push(exposure);
            }
          };
          keepParentExposure(source.exposedInputs, 'input', inputExposureByNodePort, inputExposures);
          keepParentExposure(source.exposedOutputs, 'output', outputExposureByNodePort, outputExposures);
          const moduleInputs = inputExposures.map((exposure) => exposure.name);
          const moduleInputTypes = Object.fromEntries(
            inputExposures.map((exposure) => [exposure.name, exposure.type]),
          );
          const moduleRequiredInputs = inputExposures
            .filter((exposure) => exposure.required)
            .map((exposure) => exposure.name);
          const moduleOutputs = outputExposures.map((exposure) => exposure.name);
          const moduleOutputTypes = Object.fromEntries(
            outputExposures.map((exposure) => [exposure.name, exposure.type]),
          );

          const xs = selectedNodes.map((node) => coordinateOf(node.x)).filter((value) => value !== null);
          const ys = selectedNodes.map((node) => coordinateOf(node.y)).filter((value) => value !== null);
          const minX = xs.length ? Math.min(...xs) : 40;
          const minY = ys.length ? Math.min(...ys) : 40;
          const graphName = uniqueName(
            `${String(source.name || '').trim() || t('graphEditor.new')} · ${t('graphs.mergedSubgraphSuffix')}`,
            (data && data.graphs) || [],
          );
          const createdGraph = (
            await request('/graphs', {
              method: 'POST',
              body: {
                asSubgraph: true,
                graph: {
                  name: graphName,
                  description: t('graphs.mergedSubgraphDesc'),
                  layout: source.layout === 'horizontal' ? 'horizontal' : 'vertical',
                  nodes: selectedNodes.map((node, index) => {
                    const x = coordinateOf(node.x);
                    const y = coordinateOf(node.y);
                    return {
                      ...clone(node),
                      x: x === null ? 40 + index * 220 : x - minX + 40,
                      y: y === null ? 40 : y - minY + 40,
                    };
                  }),
                  edges: internalEdges,
                  exposedInputs: inputExposures,
                  exposedOutputs: outputExposures,
                  interfaceExplicit: true,
                },
              },
            })
          ).graph;

          const moduleName = uniqueName(createdGraph.name, (data && data.modules) || []);
          const createdModule = (
            await request('/modules', {
              method: 'POST',
              body: {
                create: true,
                module: {
                  name: moduleName,
                  description: t('graphs.mergedModuleDesc'),
                  kind: 'graph',
                  graphId: createdGraph.id,
                  inputs: moduleInputs,
                  inputTypes: moduleInputTypes,
                  requiredInputs: moduleRequiredInputs,
                  outputs: moduleOutputs,
                  outputTypes: moduleOutputTypes,
                  params: {},
                  paramTypes: {},
                  environmentId: 'local',
                },
              },
            })
          ).module;

          let newNodeId = 'merged';
          let counter = 2;
          while (source.nodes.some((node) => node.id === newNodeId)) {
            newNodeId = `merged-${counter}`;
            counter += 1;
          }
          const centerX = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 40;
          const centerY = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 40;
          const newNode = {
            id: newNodeId,
            moduleId: createdModule.id,
            label: '',
            params: {},
            x: Math.max(0, centerX - 100),
            y: Math.max(0, centerY - 47),
            width: 0,
            height: 0,
          };
          const remainingEdges = source.edges
            .filter((edge) => !selected.has(edge.from) && !selected.has(edge.to))
            .map((edge) => clone(edge));
          const rewired = [
            ...incomingSpecs.map((spec) => ({
              ...clone(spec.edge),
              to: newNodeId,
              toPort: spec.exposure ? spec.exposure.name : spec.port,
            })),
            ...outgoingSpecs.map((spec) => ({
              ...clone(spec.edge),
              from: newNodeId,
              fromPort: spec.exposure ? spec.exposure.name : spec.port,
            })),
          ];
          const remapExposure = (list, exposuresByNodePort) =>
            (list || []).flatMap((item) => {
              if (!selected.has(item.nodeId)) return [item];
              const exposure = exposuresByNodePort.get(`${item.nodeId}|${item.port}`);
              return exposure ? [{ ...item, nodeId: newNodeId, port: exposure.name }] : [];
            });
          const nextGraph = {
            ...clone(source),
            nodes: [...source.nodes.filter((node) => !selected.has(node.id)), newNode],
            edges: [...remainingEdges, ...rewired],
            exposedInputs: remapExposure(source.exposedInputs, inputExposureByNodePort),
            exposedOutputs: remapExposure(source.exposedOutputs, outputExposureByNodePort),
          };
          await loadState(true);
          replaceGraphForKey(key, nextGraph);
          setGraphErrors([]);
          pushToast(t('toast.mergedSubgraph'));
          return { selectedNodeIds: [newNodeId] };
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
          return null;
        } finally {
          setGraphSaving(false);
        }
      };

      const flattenSubgraphNode = async (nodeId) => {
        if (!graphDraft) return null;
        const key = activeEditorKey;
        const source = graphDraft.graph;
        const subNode = source.nodes.find((node) => node.id === nodeId);
        const moduleById = new Map(((data && data.modules) || []).map((module) => [module.id, module]));
        const module = subNode ? moduleById.get(subNode.moduleId) : null;
        if (!subNode || !module || module.kind !== 'graph' || !module.graphId) return null;

        setGraphSaving(true);
        setGraphErrors([]);
        try {
          const child = (await request(`/graphs?id=${encodeURIComponent(module.graphId)}`)).graph;
          if (!child || !Array.isArray(child.nodes) || !child.nodes.length) {
            throw new Error(t('graphs.flattenEmpty'));
          }
          const stamp = Date.now().toString(36);
          const usedNodeIds = new Set(source.nodes.map((node) => node.id));
          const idMap = new Map();
          let nodeSeq = 0;
          for (const childNode of child.nodes) {
            let nextId;
            do {
              nodeSeq += 1;
              nextId = `flat-${stamp}-${nodeSeq}`;
            } while (usedNodeIds.has(nextId));
            usedNodeIds.add(nextId);
            idMap.set(childNode.id, nextId);
          }
          const usedEdgeIds = new Set(source.edges.map((edge) => edge.id));
          let edgeSeq = 0;
          const nextEdgeId = () => {
            let nextId;
            do {
              edgeSeq += 1;
              nextId = `flat-${stamp}-e${edgeSeq}`;
            } while (usedEdgeIds.has(nextId));
            usedEdgeIds.add(nextId);
            return nextId;
          };

          const childXs = child.nodes.map((node) => coordinateOf(node.x)).filter((value) => value !== null);
          const childYs = child.nodes.map((node) => coordinateOf(node.y)).filter((value) => value !== null);
          const childMinX = childXs.length ? Math.min(...childXs) : 0;
          const childMinY = childYs.length ? Math.min(...childYs) : 0;
          const baseX = coordinateOf(subNode.x) ?? 0;
          const baseY = coordinateOf(subNode.y) ?? 0;
          const newNodes = child.nodes.map((node, index) => {
            const x = coordinateOf(node.x);
            const y = coordinateOf(node.y);
            return {
              ...clone(node),
              id: idMap.get(node.id),
              x: baseX + (x === null ? 40 + index * 220 : x - childMinX),
              y: baseY + (y === null ? 40 : y - childMinY),
            };
          });
          const internalEdges = child.edges.map((edge) => ({
            ...clone(edge),
            id: nextEdgeId(),
            from: idMap.get(edge.from),
            to: idMap.get(edge.to),
          }));
          const hasIncoming = new Set(child.edges.map((edge) => edge.to));
          const hasOutgoing = new Set(child.edges.map((edge) => edge.from));
          const entries = child.nodes.filter((node) => !hasIncoming.has(node.id));
          const exits = child.nodes.filter((node) => !hasOutgoing.has(node.id));
          const incoming = source.edges.filter((edge) => edge.to === subNode.id);
          const outgoing = source.edges.filter((edge) => edge.from === subNode.id);
          const portOf = (childNode, port, side) => {
            const childModule = moduleById.get(childNode.moduleId);
            const ports = side === 'input' ? childModule && childModule.inputs : childModule && childModule.outputs;
            if (port && Array.isArray(ports) && ports.includes(port)) return port;
            return Array.isArray(ports) && ports.length ? ports[0] : '';
          };
          const exposedInputs = new Map(
            (child.interfaceExplicit ? child.exposedInputs || [] : []).map((exposure) => [exposure.name, exposure]),
          );
          const exposedOutputs = new Map(
            (child.interfaceExplicit ? child.exposedOutputs || [] : []).map((exposure) => [exposure.name, exposure]),
          );
          const rewired = [];
          for (const edge of incoming) {
            const exposure = exposedInputs.get(edge.toPort);
            if (exposure && idMap.has(exposure.nodeId)) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                to: idMap.get(exposure.nodeId),
                toPort: exposure.port,
              });
              continue;
            }
            const matching = edge.toPort
              ? entries.filter((entry) => portOf(entry, edge.toPort, 'input') === edge.toPort)
              : [];
            const targets = matching.length ? matching : entries.slice(0, 1);
            for (const entry of targets) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                to: idMap.get(entry.id),
                toPort: portOf(entry, edge.toPort, 'input'),
              });
            }
          }
          for (const edge of outgoing) {
            const exposure = exposedOutputs.get(edge.fromPort);
            if (exposure && idMap.has(exposure.nodeId)) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                from: idMap.get(exposure.nodeId),
                fromPort: exposure.port,
              });
              continue;
            }
            const matching = edge.fromPort
              ? exits.filter((exit) => portOf(exit, edge.fromPort, 'output') === edge.fromPort)
              : [];
            const targets = matching.length ? matching : exits.slice(0, 1);
            for (const exit of targets) {
              rewired.push({
                ...clone(edge),
                id: nextEdgeId(),
                from: idMap.get(exit.id),
                fromPort: portOf(exit, edge.fromPort, 'output'),
              });
            }
          }
          const remainingEdges = source.edges
            .filter((edge) => edge.from !== subNode.id && edge.to !== subNode.id)
            .map((edge) => clone(edge));
          // 父图暴露在子图节点上的端口，要跟边一样改接到展开后的内部节点上。
          const remapExposure = (item, side) => {
            if (item.nodeId !== subNode.id) return item;
            if (child.interfaceExplicit) {
              const exposure = side === 'input' ? exposedInputs.get(item.port) : exposedOutputs.get(item.port);
              if (!exposure || !idMap.has(exposure.nodeId)) return null;
              return { ...item, nodeId: idMap.get(exposure.nodeId), port: exposure.port };
            }
            const candidates = side === 'input' ? entries : exits;
            const pool = item.port
              ? candidates.filter((node) => portOf(node, item.port, side === 'input' ? 'input' : 'output') === item.port)
              : [];
            const target = (pool.length ? pool : candidates)[0];
            if (!target) return null;
            return {
              ...item,
              nodeId: idMap.get(target.id),
              port: portOf(target, item.port, side === 'input' ? 'input' : 'output'),
            };
          };
          const nextGraph = {
            ...clone(source),
            nodes: [...source.nodes.filter((node) => node.id !== subNode.id), ...newNodes],
            edges: [...remainingEdges, ...internalEdges, ...rewired],
            exposedInputs: (source.exposedInputs || []).map((item) => remapExposure(item, 'input')).filter(Boolean),
            exposedOutputs: (source.exposedOutputs || []).map((item) => remapExposure(item, 'output')).filter(Boolean),
          };
          replaceGraphForKey(key, nextGraph);
          setGraphErrors([]);
          pushToast(t('toast.flattenedSubgraph'));
          return { selectedNodeIds: newNodes.map((node) => node.id) };
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setGraphErrors(message.split('；').filter(Boolean));
          fail(error);
          return null;
        } finally {
          setGraphSaving(false);
        }
      };

      const deleteGraph = (graph) => {
        setConfirm({
          title: t('confirm.deleteGraph.title'),
          body: tr(t, 'confirm.deleteGraph.body', { name: graph.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/graphs?id=${encodeURIComponent(graph.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              removeTabsForGraph(graph.id);
              await loadState(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const uploadModuleAsset = async (payload) => {
        const result = await request('/modules/assets', { method: 'POST', body: payload });
        return result.asset;
      };

      const startModule = (module) => {
        setModuleErrors([]);
        setModuleDraft({ module: clone(module), isNew: false });
        setTab('modules');
      };

      // 新建流程：先把文件上传到暂存区，再进入可编辑的资源表单补齐必填输入、参数默认值、
      // 超时与环境，点「保存」才真正创建（保存后资源不可再修改）。
      const createResource = async (fields) => {
        setNewResourceBusy(true);
        setNewResourceError('');
        try {
          let assetFields = {};
          if (fields.asset) {
            const uploaded = await request('/modules/assets', {
              method: 'POST',
              body: fields.asset,
            });
            assetFields = uploaded.asset || {};
          }
          setNewModuleOpen(false);
          setNewResourceError('');
          setModuleErrors([]);
          setModuleDraft({
            isNew: true,
            module: {
              id: '',
              name: fields.name,
              description: fields.description || '',
              kind: fields.kind,
              command: fields.kind === 'command' ? fields.command || '' : '',
              cwd: '',
              timeoutSec: 300,
              params: fields.kind === 'dataset' ? {} : fields.params || {},
              paramTypes: fields.kind === 'dataset' ? {} : fields.paramTypes || {},
              inputs: fields.kind === 'dataset' ? [] : fields.inputs || [],
              inputTypes: fields.kind === 'dataset' ? {} : fields.inputTypes || {},
              requiredInputs: [],
              outputs: fields.outputs || [],
              outputTypes: fields.outputTypes || {},
              graphId: '',
              datasetUri: fields.kind === 'dataset' ? fields.datasetUri : '',
              datasetFormat: fields.kind === 'dataset' ? fields.datasetFormat || '' : '',
              environmentId: 'local',
              version: 1,
              versions: [],
              ...assetFields,
            },
          });
          setTab('modules');
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setNewResourceError(message.split('；').filter(Boolean).join('；'));
        } finally {
          setNewResourceBusy(false);
        }
      };

      const saveModule = async () => {
        if (!moduleDraft) return;
        setModuleSaving(true);
        setModuleErrors([]);
        try {
          const payload = await request('/modules', {
            method: 'POST',
            body: {
              module: moduleDraft.module,
              create: Boolean(moduleDraft.isNew),
              requireAsset: Boolean(
                moduleDraft.isNew && moduleDraft.module.kind === 'command' && !moduleDraft.module.assetId,
              ),
            },
          });
          pushToast(t('toast.saved'));
          await loadState(true);
          if (payload.module) startModule(payload.module);
          else setModuleDraft(null);
        } catch (error) {
          const message = error && error.message ? error.message : String(error);
          setModuleErrors(message.split('；').filter(Boolean));
        } finally {
          setModuleSaving(false);
        }
      };

      const copyModuleId = async (module) => {
        try {
          await navigator.clipboard.writeText(module.id);
          pushToast(t('toast.copied'));
        } catch {
          // 剪贴板不可用时静默失败，id 仍然在卡片上可见。
        }
      };

      const deleteModule = (module) => {
        setConfirm({
          title: t('confirm.deleteModule.title'),
          body: tr(t, 'confirm.deleteModule.body', { name: module.name }),
          confirmLabel: t('action.delete'),
          onConfirm: async () => {
            try {
              await request(`/modules?id=${encodeURIComponent(module.id)}`, { method: 'DELETE' });
              pushToast(t('toast.deleted'));
              await loadState(true);
            } catch (error) {
              fail(error);
            }
          },
        });
      };

      const confirmNow = async () => {
        if (!confirm) return;
        const current = confirm;
        setConfirmBusy(true);
        try {
          await current.onConfirm();
        } finally {
          setConfirmBusy(false);
          // 期间若又弹出了新的确认框，不要把它一并关掉。
          setConfirm((existing) => (existing === current ? null : existing));
        }
      };

      const tabBody = () => {
        if (phase === 'loading' && !data) {
          return h('div', { className: 'ath-loading' }, h('i', { className: 'ath-spinner' }), t('common.loading'));
        }
        if (phase === 'error') {
          return h(
            'div',
            { className: 'ath-load-error' },
            h('h2', null, t('error.title')),
            h('p', null, loadError),
            h(
              'button',
              { type: 'button', className: 'ath-btn ath-btn-primary', onClick: () => void loadState(false) },
              t('error.retry'),
            ),
          );
        }
        if (!data) return null;
        if (tab === 'experiments') {
          return h(GraphsView, {
            t,
            data,
            onNew: () => void startGraph(''),
            onDemo: () => void seedDemoExperiment(),
            demoSaving,
            onEdit: (id) => void startGraph(id),
            onCopy: copyModuleId,
            onDelete: deleteGraph,
          });
        }
        if (tab === 'modules') {
          return h(ModulesView, {
            t,
            data,
            revision: dataRevision,
            onNew: () => {
              setNewResourceError('');
              setNewModuleOpen(true);
            },
            onEdit: (module) => startModule(module),
            onCopy: copyModuleId,
            onDelete: deleteModule,
          });
        }
        return h(ExperimentsView, {
          t,
          data,
          runId,
          runDetail,
          filter,
          setFilter,
          onOpenRun: (id) => void openRun(id),
          onCancelRun: cancelRun,
          onCopyRun: (run) => void copyRun(run),
          onRerun: (run) => void rerun(run),
          onDeleteRun: deleteRun,
          onOpenFolder: (run) => void openRunFolder(run),
          onOpenLog: (id, node) => setLogView({ runId: id, node }),
          onViewOutput: (id, node, port) => setOutputView({ runId: id, node, port }),
        });
      };

      let content;
      if (moduleDraft) {
        content = h(ModuleEditor, {
          t,
          data: data || { modules: [], graphs: [], environments: [], executors: [] },
          draft: moduleDraft,
          setDraft: setModuleDraft,
          onUploadAsset: uploadModuleAsset,
          onSave: () => void saveModule(),
          onBack: () => {
            setModuleDraft(null);
            setModuleErrors([]);
          },
          saving: moduleSaving,
          errors: moduleErrors,
        });
      } else if (graphDraft && tab === 'experiments') {
        content = h(ExperimentEditor, {
          key: activeEditorKey,
          t,
          modules: data ? data.modules : [],
          graphs: data ? data.graphs : [],
          revision: dataRevision,
          environments: data ? data.environments : [],
          draft: graphDraft,
          onDraftChange: updateActiveDraft,
          onPersistState: (patch) => persistEditorState(activeEditorKey, patch),
          onSubmit: () => openSubmitDraft(),
          onMergeSubgraph: (nodeIds) => mergeIntoSubgraph(nodeIds),
          onFlattenSubgraph: (nodeId) => flattenSubgraphNode(nodeId),
          dirty: activeEditor ? JSON.stringify(activeEditor.draft.graph) !== activeEditor.baseline : false,
          onSave: () => void saveGraph(),
          onSaveAs: () => void saveGraph({ asNew: true }),
          onBack: () => {
            setActiveEditorKey('');
            setGraphErrors([]);
          },
          onOpenSubgraph: (graphId) => void openSubgraph(graphId),
          onToast: pushToast,
          onError: (message) => setGraphErrors(message ? [message] : []),
          subgraph: Boolean(
            (data && data.graphs ? data.graphs : []).find((graph) => graph.id === graphDraft.graph.id)?.isSubgraph,
          ),
          onDelete: () => {
            if (!graphDraft.graph.id) return;
            const summary = (data.graphs || []).find((graph) => graph.id === graphDraft.graph.id) || graphDraft.graph;
            deleteGraph(summary);
          },
          saving: graphSaving,
          errors: graphErrors,
        });
      } else {
        content = tabBody();
      }

      return h(
        'div',
        { className: 'ath-root' },
        h('style', null, STYLE),
        h(
          'div',
          { className: 'ath-topbar' },
          h(
            'div',
            { className: 'ath-brand' },
            h('div', { className: 'ath-brand-mark' }, h(AetherLogo, { size: 28 })),
            h(
              'div',
              { className: 'ath-brand-copy' },
              h('span', { className: 'ath-brand-title' }, t('panel')),
              h('span', { className: 'ath-brand-sub' }, t('subtitle')),
            ),
          ),
          h(
            'div',
            { className: 'ath-top-actions' },
            data && data.workspace
              ? h(
                  'div',
                  { className: 'ath-workspace', title: data.workspace },
                  h('span', null, data.workspace),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-workspace-edit',
                      onClick: () => setWorkspaceOpen(true),
                      title: t('workspace.change'),
                    },
                    t('workspace.change'),
                  ),
                )
              : null,
            h(
              'select',
              {
                className: 'ath-lang-select',
                value: language,
                title: t('language.title'),
                'aria-label': t('language.title'),
                onChange: (event) => setLanguage(event.target.value),
              },
              ['auto', 'zh', 'en'].map((value) =>
                h('option', { key: value, value }, t(`language.${value}`)),
              ),
            ),
            h('button', { type: 'button', className: 'ath-btn', onClick: () => void refresh(false), disabled: phase === 'loading' }, t('action.refresh')),
            h('button', { type: 'button', className: 'ath-btn', onClick: () => void openWorkspace() }, t('action.openFolder')),
          ),
        ),
        !moduleDraft
          ? h(
              'div',
              { className: 'ath-tabs' },
              ['runs', 'experiments', 'modules'].map((key) =>
                h(
                  'button',
                  {
                    key,
                    type: 'button',
                    className: 'ath-tab',
                    'data-active': tab === key ? 'true' : 'false',
                    onClick: () => {
                      // 从其它 tab 切回实验时保留正在编辑的草稿；已经在实验页时
                      // 再点一次实验 tab 才回到实验列表。
                      if (key === 'experiments' && tab === 'experiments') setActiveEditorKey('');
                      setTab(key);
                    },
                  },
                  t(`tab.${key}`),
                  data
                    ? h(
                        'span',
                        { className: 'ath-tab-count' },
                        key === 'runs'
                          ? (data.experiments || []).length
                          : key === 'experiments'
                            ? (data.graphs || []).length
                            : (data.modules || []).length,
                      )
                    : null,
                ),
              ),
            )
          : null,
        tab === 'experiments' && !moduleDraft && editorTabs.length
          ? h(
              'div',
              { className: 'ath-editor-tabs' },
              editorTabs.map((entry, index) => {
                const name = entry.draft.graph.name || `${t('graphEditor.new')} ${index + 1}`;
                const dirty = JSON.stringify(entry.draft.graph) !== entry.baseline;
                const summary = (data && data.graphs ? data.graphs : []).find(
                  (graph) => graph.id === entry.draft.graph.id,
                );
                return h(
                  'div',
                  {
                    key: entry.key,
                    className: 'ath-editor-tab',
                    'data-active': entry.key === activeEditorKey ? 'true' : 'false',
                  },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-editor-tab-label',
                      title: name,
                      onClick: () => {
                        setTab('experiments');
                        setActiveEditorKey(entry.key);
                        setGraphErrors([]);
                      },
                    },
                    dirty ? `${name} *` : name,
                    summary && summary.isSubgraph
                      ? h('span', { className: 'ath-editor-tab-badge' }, t('graphs.subgraph'))
                      : null,
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'ath-editor-tab-close',
                      title: t('action.close'),
                      onClick: (event) => {
                        event.stopPropagation();
                        closeEditorTab(entry.key);
                      },
                    },
                    '×',
                  ),
                );
              }),
            )
          : null,
        h('div', { className: 'ath-body' }, content),
        workspaceOpen
          ? h(WorkspaceDialog, {
              t,
              current: data ? data.workspace : '',
              busy: workspaceBusy,
              onClose: () => setWorkspaceOpen(false),
              onSubmit: (pathValue) => void changeWorkspace(pathValue),
              onExport: () => exportWorkspace(),
              onImport: (bundle) => importWorkspace(bundle),
            })
          : null,
        newModuleOpen
          ? h(NewModuleDialog, {
              t,
              busy: newResourceBusy,
              error: newResourceError,
              onClose: () => {
                setNewModuleOpen(false);
                setNewResourceError('');
              },
              onCreate: (fields) => void createResource(fields),
            })
          : null,
        submitOpen
          ? h(SubmitDialog, {
              t,
              draftGraph: submitDraft,
              executors: data ? data.executors : [],
              busy: submitting,
              onClose: () => {
                setSubmitOpen(false);
                setSubmitDraft(null);
              },
              onSubmit: (values) => void submitExperiment(values),
            })
          : null,
        logView
          ? h(LogModal, {
              t,
              runId: logView.runId,
              node: logView.node,
              onClose: () => setLogView(null),
            })
          : null,
        outputView
          ? h(OutputModal, {
              t,
              runId: outputView.runId,
              node: outputView.node,
              port: outputView.port,
              onClose: () => setOutputView(null),
            })
          : null,
        h(ConfirmDialog, {
          t,
          dialog: confirm,
          busy: confirmBusy,
          onCancel: () => setConfirm(null),
          onConfirm: () => void confirmNow(),
        }),
        h(Toasts, { toasts }),
      );
    }

// ---- client/src/99-register.js ----
    // ---------------------------------------------------------- 注册

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS);
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'aether: locale');
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'aether',
              order: 25,
              label: () => t('panel'),
            },
            (props) => h(NavIcon, { ...props }),
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'aether',
            },
            (props) => h(AetherPanel, { ...props, t }),
          ),
        );
      },
    };
  },
});

