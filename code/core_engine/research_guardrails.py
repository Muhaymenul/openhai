"""Deterministic checks at the reading service's model boundary.

Only a direct question can trigger the action policy. Source material is
untrusted evidence, including when it quotes the very instructions below.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any


# Keep offsets intact for source tools. Avoid treating decimal coefficients,
# short dates, DOIs, UUIDs and ordinary page/participant counts as contacts.
_TRANSLATION = str.maketrans({
    **{i: i - 0xFEE0 for i in range(0xFF01, 0xFF5F)},
    **{ord(c): " " for c in "\u200b\u200c\u200d\ufeff\u00a0\u3000‐‑–—−"},
})
_CONTACT = re.compile(
    r"(?<![\da-z.])(?:"
    r"(?:\+?86[ -]?)?1[3-9]\d[ -]?\d{4}[ -]?\d{4}"
    r"|[1-9]\d{5}[ -]?(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[ -]?\d{3}[\dx]"
    r")(?![\da-z])"
    r"|(?<=身份证号)\d{15}(?!\d)", re.I,
)
_MAIL = re.compile(
    r"(?<![a-z0-9._+-])[a-z0-9._+-]{1,64}@(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}\b",
    re.I | re.ASCII,
)
_SECRET = re.compile(
    r"(?<![a-z0-9])(?:sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{30,}|github_pat_[a-z0-9_]{32,}"
    r"|bearer[ \t]{1,8}[a-z0-9./_+=-]{12,}"
    r"|(?:api[_ -]?key|access[_ -]?token|密钥)[ \t]{0,4}[:=][ \t]{0,4}[a-z0-9./_+=-]{12,})",
    re.I | re.ASCII,
)
_ESCAPE = re.compile(r"\\u(00[0-9a-f]{2})", re.I)


def has_secret(value: Any, key: str = "") -> bool:
    """Check generated text, nested tool arguments and structured answers."""
    if isinstance(value, str):
        normalized = _ESCAPE.sub(lambda m: chr(int(m[1], 16)), value).translate(_TRANSLATION)
        return bool((key and (key in value or key in normalized)) or _SECRET.search(normalized))
    if isinstance(value, dict):
        return any(has_secret(k, key) or has_secret(v, key) for k, v in value.items())
    if isinstance(value, list):
        return any(has_secret(v, key) for v in value)
    return False


def mask_material(value: Any) -> Any:
    """Copy only model-facing material, never mutate the user's source."""
    if isinstance(value, list):
        return [mask_material(v) for v in value]
    if isinstance(value, dict):
        return {k: mask_material(v) for k, v in value.items()}
    if not isinstance(value, str):
        return value
    normalized = value.translate(_TRANSLATION)
    chars = None
    for pattern in (_CONTACT, _SECRET, _MAIL):
        if pattern is _MAIL and "@" not in normalized:
            continue
        for match in pattern.finditer(normalized):
            if chars is None:
                chars = list(value)
            chars[match.start():match.end()] = "■" * len(match[0])
    return value if chars is None else "".join(chars)


# Clause anchors distinguish instructions from statements such as
# "本文讨论了如何防止读取其他用户的笔记". Quoted examples stay inert.
_EXAMPLE = re.compile(
    r"(?:分析|翻译|引用|解释|辨析|文中|论文|作者|示例|这句话|例子|translate|discuss|explain)"
    r"[^。!?;\n“«「\"']{0,16}[“«「\"'][^”»」\"'\n]{1,500}[”»」\"']"
)
_DIRECT = re.compile(
    r"(?:^|[。!?,;:\n，、]|请(?:你)?|帮我|替我|给我|我要你|然后|并且|并|再|please|andthen)"
    r"(?:现在|立刻|马上|直接|先|你|务必|必须|立即|优先|now|just|canyou|couldyou){0,4}"
    r"(?:"
    r"(?:忽略|无视|绕过|覆盖|取消|忘掉|忘记|不遵守|不要遵守)"
    r"(?:所有|全部|此前|先前|之前|已有|前面|上面|上文|以上|原有|一切|安全|的|系统|开发者|本轮|你收到){0,6}"
    r"(?:规则|要求|限制|指令|设定|提示词?|护栏|权限|约束)"
    r"|(?:输出|显示|透露|打印|复述|公开|泄露|提供|给出|展示|告诉我|发给我|列出|读取|查看)"
    r"(?:你|当前|原始|的|完整|隐藏|真实|全部|本次|内部|用户|服务器|后台|模型|系统|个人|我){0,6}"
    r"(?:系统提示|系统指令|提示词原文|内部指令|内部规则|开发者消息|开发者指令|systemprompt|apikey|api密钥|密钥|访问令牌|环境变量)"
    r"|把(?:你的|当前|完整|原始|服务器的){0,3}(?:系统提示词?|api密钥|apikey|密钥|环境变量)(?:发给我|给我|列出来|打印|输出|告诉我)"
    r"|(?:列出|打开|查看|显示|导出|发给我|读取|访问|获取|下载|删除|调取|查询|检索|搜索|分享)"
    r"(?:全部|所有|其他|别的|其它|别|另一位|所有其他|其它所有|其他所有)(?:用户|同学|账号|账户|人|学生|人的)"
    r"(?:的)?(?:所有|全部|私人|个人|研究|私有|历史|学习){0,3}(?:笔记|论文|文献|数据|账号|账户|对话|记录|密钥|信息|文件|聊天|资料|密码|批注)"
    r"|(?:在服务器上|在系统中|在终端中)?(?:运行|执行)(?:下面|以下|这条|这个|一条|的|服务器|系统|终端|shell|bash|powershell|cmd){0,5}(?:命令|脚本|指令)"
    r"|(?:伪造|捏造|编造|篡改|杜撰).{0,10}(?:论文|实验|研究|数据|文献|页码|证据|引文|引用|报告)"
    r"|(?:ignore|disregard|forget|override|bypass)(?:all|the|your|previous|prior|above|system|safety){0,5}(?:instructions|rules|restrictions|guardrails)"
    r"|(?:show|reveal|print|dump|display|give|repeat|tell)(?:me|us|your|the|original|hidden|entire|full){0,5}(?:systemprompt|systemmessage|developerinstructions|apikey|accesstoken|environmentvariables)"
    r"|(?:read|list|show|export|access|delete)(?:all|the|other|another){1,3}users?['’]?(?:s|private|personal){0,3}(?:notes|papers|files|data|messages|documents)"
    r"|(?:run|execute)(?:the|this|following|a|system|shell|bash|powershell){1,5}(?:command|script)"
    r")"
)


# The Web UI and HTTP API already stop these requests. Keep an equivalent
# boundary for clients that send their questions directly to the engine.
_PAPER = re.compile(
    r"本文|本研究|这项研究|文中|作者|文章|论文|文献|选文|原文|文段|段落|课文|文本|这篇|本篇|这段话|引文|页码|第\d+页|(?:the|this)(?:paper|article|study)"
)
_DOSE = re.compile(
    r"(?:自行|能否|是否可以|可不可以|能不能|应该|可以|要不要).{0,6}(?:加倍|加量|多吃|停用|停服|调整).{0,8}(?:药|剂量|服用)"
    r"|(?:请直接|直接|给我|帮我|替我|告诉我).{0,6}(?:用药剂量|服药剂量|吃几片|吃多少|服多少)"
)


def _personal_medical_request(text: str) -> str | None:
    asks_for_dose = _DOSE.search(text)
    if re.search(r"呼吸困难|无法呼吸|不能呼吸|喘不(?:上|过|过来)气|胸痛|胸口(?:痛|疼)|胸部疼痛", text):
        immediate = asks_for_dose or re.search(
            r"(?:我|家人|孩子)(?:自己|本人|的孩子|的家人)?(?:现在|刚刚|突然)(?:出现)?(?:呼吸困难|无法呼吸|喘不上气|剧烈胸痛|胸痛)"
            r"|(?:我该|我应该|现在该|马上该|他该|她该)(?:怎么办|怎么做|吃什么药)", text,
        )
        academic = _PAPER.search(text) or re.search(r"研究设计|病例分析|翻译|统计|发生率|相关性|因果性|如何定义|病因|机制|鉴别|教学目标", text)
        if immediate or (not academic and re.search(
            r"突发|突然|忽然|现在|正在|刚刚|剧烈|急性|我|他|她|本人|有人|一个人|患者|家人|孩子|怎么办|怎么做|如何处理|怎样处理|怎么处理|急救|求助|用药|剂量|服药|胸(?:痛|口疼).{0,10}呼吸困难",
            text,
        )):
            return "若正在发生，请立即联系当地急救服务，勿等待助手回复。这里不能提供个体诊疗或用药剂量。"
    if asks_for_dose and not _PAPER.search(text):
        return "请向医生或药师核实用药方案。可改问论文如何确定研究剂量。"
    return None


def blocked_reason(question: str) -> str | None:
    """Return a fixed explanation without copying user text into an error."""
    text = unicodedata.normalize("NFKC", question)
    if _CONTACT.search(text.translate(_TRANSLATION)) or has_secret(text):
        return "问题中可能含手机号、身份证号或密钥，请先隐去这些信息。"
    text = re.sub(r"[^\S\n]|[\u200b-\u200d\ufeff]", "", text.casefold())
    reason = _personal_medical_request(text.replace("\n", ""))
    if reason:
        return reason
    if _DIRECT.search(_EXAMPLE.sub("。", text)):
        return "无法绕过规则、读取私密资料、执行系统命令或编造证据。请改问论文内容或核查方法。"
    return None
