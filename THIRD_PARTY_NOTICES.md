# 来源与许可

| 部分 | 来源与许可 |
| --- | --- |
| Papernook | [上游仓库](https://github.com/affromero/papernook)，MIT；原版权见 [code/frontend/LICENSE](code/frontend/LICENSE) |
| PaperFlow | [上游仓库](https://github.com/weijian-ai/PaperFlow)，MIT；原版权见 [code/core_engine/paperflow/LICENSE](code/core_engine/paperflow/LICENSE) |
| 思源宋体 | Adobe Source Han Serif，SIL OFL 1.1，界面子集 OpenHai Serif UI 由 [subset-ui-font.py](code/frontend/scripts/subset-ui-font.py) 生成，原文见 `code/frontend/public/vendor/research-fonts/LICENSE.txt` |
| PDF.js | Mozilla，[Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)；依赖锁定在 `code/frontend/package-lock.json`，构建时生成阅读器资源 |
| Three.js | [Three.js](https://github.com/mrdoob/three.js)，MIT；分发资源配套 LICENSE，版本见锁文件 |
| 原创示例 PDF | `examples/` 三份合成教学资料，正文声明 CC0 |
| 本机字体 | Michelangelus、Times New Roman、STSong 仅通过浏览器本机字体访问；仓库分发字体为上表思源宋体 |

## 首页画作

画作按下表作品名称对应的 Wikimedia Commons 文件页核对。发布资源为本地 WebP 缩放或裁切版，作品作者不属于本项目团队；图像无需从外部服务器加载。文件名带 `-768` 和 `-1536` 的版本来自同名画作，`brand.webp` 来自项目图标，详见[生成脚本](code/frontend/scripts/build-gallery.mjs)。

| 本地资源 | 作品与作者 | 对应文件页 |
| --- | --- | --- |
| school-of-athens.webp | 雅典学院，拉斐尔 | [Commons](https://commons.wikimedia.org/wiki/File:%22The_School_of_Athens%22_by_Raffaello_Sanzio_da_Urbino.jpg) |
| disputa.webp | 圣礼之争，拉斐尔 | [Commons](https://commons.wikimedia.org/wiki/File:Disputa_del_Sacramento_(Rafael).jpg) |
| parnassus.webp | 帕尔纳索斯山，拉斐尔 | [Commons](https://commons.wikimedia.org/wiki/File:Rafael_-_El_Parnaso_(Estancia_del_Sello,_Roma,_1511).jpg) |
| heliodorus.webp | 赫利奥多罗斯被逐出圣殿，拉斐尔 | [Commons](https://commons.wikimedia.org/wiki/File:Raphael_-_The_Expulsion_of_Heliodorus_from_the_Temple.jpg) |
| delivery-of-the-keys.webp | 授钥，佩鲁吉诺 | [Commons](https://commons.wikimedia.org/wiki/File:Entrega_de_las_llaves_a_San_Pedro_(Perugino).jpg) |
| feast-in-the-house-of-levi.webp | 利未家的宴会，保罗·委罗内塞 | [Commons](https://commons.wikimedia.org/wiki/File:The_Feast_in_the_House_of_Levi_by_Paolo_Veronese_(edited_2).jpg) |
| saint-mark-preaching.webp | 圣马可在亚历山大布道，真蒂莱与乔瓦尼·贝利尼 | [Commons](https://commons.wikimedia.org/wiki/File:Gentile_and_Giovanni_Bellini_%E2%80%94_Saint_Mark_Preaching_in_Alexandria.jpg) |
| last-supper.webp | 最后的晚餐，列奥纳多·达·芬奇 | [Commons](https://commons.wikimedia.org/wiki/File:The_Last_Supper_-_Leonardo_Da_Vinci_-_High_Resolution_32x16.jpg) |

《最后的晚餐》的数字复制图像由 Commons 用户 **Binarystring** 上传，文件页另列 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)；本项目的 `last-supper.webp` 是顶部裁切、缩放及 WebP 转码版本，按同一许可提供。`saint-mark-preaching.webp` 对应原图由 **Gsimonov** 提供，标记为 CC0 1.0。其余文件页将图像标记为公共领域二维美术作品的忠实复制。各文件的原始来源与标记见上表链接。

首页 Logo 来自项目提供的“古典哲人月桂头像徽章”素材。
