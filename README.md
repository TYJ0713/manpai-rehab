# 慢拍 · Manpai

一个在浏览器本机运行的中文跟练计时器。用自己已有的计划练习，听完整句口令再进入下一拍。没有账号、内置治疗方案或广告，不需要安装依赖。

**快速试用**：打开首页 → 试用播放器 → 开始跟练。演示只测试口令和计时，不要求做动作，不计入记录。也可选择“手动添加项目”，配上自己的视频、截图或照片，然后填写计时或四拍口令。

## 能做什么

- 任意选起点；开始前可用手柄、上移和下移按钮排序。播放时锁定顺序，切到后台自动暂停，可从断点继续。
- 普通话口令保持原语速。支持标准、0.75 倍节奏、1.5 倍间隔和 0.5 倍节奏，另可加停顿和延长组间休息。计时项目仍按实际秒数计时，分钟提醒循环使用四条口令。
- 照片和视频仅在设备上显示。允许每个项目附一个本机文件，单个不超过 180 MB。播放取决于浏览器支持的格式；推荐 JPG、PNG 和 MP4。无法播放时可更换素材。需要手动填写动作内容，不从图像推断伤情。可保存公开视频链接与独立动作备注，设定起止秒数（默认 0–5 秒），本机视频可重复选定片段。YouTube 通过隔离的官方嵌入播放器尝试播放/循环，起点受关键帧及平台限制；小红书等普通网页链接仅保留原址，无法直接内嵌时使用自己有权使用的本机素材。没有自动动作识别、视频下载或绕过平台限制。
- “记录”展示最近七日的播放数量，可关闭、导出或清除；不代表实际训练完成或恢复程度。“资料”可按关键词查阅来源和整理就诊问题。

## 个人资料与边界

本工具不作诊断、风险分级、动作适用性判断或疗效保证。按专业人员已确认的方案使用。紧急情况请直接联系所在地急救服务，不要依赖本工具。

计划、断点、设置和每日播放数使用当前站点的 localStorage，素材使用 IndexedDB。只保留最近 90 个有播放的日期。没有跨设备自动同步或应用层加密。共用浏览器或同源网页可能访问站点数据；建议单独的可信来源与个人浏览器配置，不要使用公用电脑。隐私模式、清除站点数据或浏览器回收空间都可能使记录丢失。

“计划 → 导出计划”生成 manpai.plan.v1 JSON，包含名称、说明、时长或次数、口令、顺序、提示、可选视频链接、片段范围及备注。换设备后使用“导入计划”并核对内容。文件上限 256 KiB，最多 60 个项目；导入会替换当前计划及其本机素材副本、进度。播放记录另行导出，只供查阅。两种导出均不含素材，请自行保管原文件及备份。不要把真实计划、媒体、日志或诊疗资料提交到公开仓库。

应用不上传计划或本机素材；主动选择外部播放时，浏览器会访问该视频来源，第三方可能按其政策接收请求信息。YouTube 脚本只能在不允许同源访问的隔离 iframe 中加载。语音仅使用系统标为本机的中文声音，没有合适语音时显示文字。静态托管服务会正常接收页面请求；点击外部资料将访问第三方网站。可在“本机数据管理”查看及清除本机数据。

## 运行与验证

将 index.html、style.css、core.js、player.js、clips.js、app.js 及 youtube.html、youtube.js、youtube.css 放在同一目录，使用独立 HTTPS 静态站点或开发用 localhost 打开。没有打包、登录或 API 密钥要求。GitHub Pages 可使用仓库根目录；请注意同一主机不同路径不等于独立来源。直接打开 file:// 时浏览器对存储、语音和多媒体的支持可能不同。这里是网页版本，尚非 iOS 商店应用；后续工作见 [iOS 发布准备](APP_STORE.md)。

使用 Node.js 20 或以上运行：

    node --test test/*.test.cjs

自动测试使用合成数据。手工核对浏览器可用语音、暂停/续练、后台、导入前预览、替换与删除素材、清除数据，以及小屏幕和键盘操作。

## 教育资料与界面参考

- [NHS · 膝痛](https://www.nhs.uk/symptoms/knee-pain/)、[踝痛](https://www.nhs.uk/symptoms/foot-pain/ankle-pain/)、[肩痛](https://www.nhs.uk/symptoms/shoulder-pain/)、[扭伤与拉伤](https://www.nhs.uk/conditions/sprains-and-strains/)：一般就医提醒，非完整风险筛查。
- [AAOS · 半月板](https://www.orthoinfo.org/bodypart/kneelower-leg/meniscus-tears/)、[MedlinePlus · 运动损伤](https://medlineplus.gov/sportsinjuries.html)：了解个体评估所需信息。
- [PhysiApp](https://support.physiapp.com/article/405-how-do-i-access-my-exercise-programme)、[Medbridge GO 使用手册，第 7 页](https://www.medbridge.com/resources/access/?name=hep-quick-reference.pdf#page=7)：参考分项播放、计划列表与记录方式。未复用其素材、代码或处方，亦无关联或背书。

## 授权

[MIT](LICENSE) 仅适用于本项目的原创代码和文档，不包括用户文件及外部网站内容。

视频嵌入参考：[YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference)；[小红书分享开放平台](https://agora.xiaohongshu.com/doc/ability) 公开文档主要提供向小红书分享的能力，不等同于读取任意视频。
