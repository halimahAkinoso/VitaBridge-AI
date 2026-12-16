"""
Nura general-education layer.

Answers *general* preventive-health questions ("how does sleep affect the
brain?") from a short curated library, so Nura is useful offline and never
needs to send personal data anywhere. Questions about the person's own
records are left to the grounded rule engine in routers/agents.py.

Content is general public-health guidance written for this prototype. It is
not clinically validated and must be reviewed by the clinical lead before
any real-world use.
"""
from __future__ import annotations

import re
from typing import Optional

# Words that mean the person is asking about *their own* record. These go to
# the grounded rules, which only use saved, timestamped data.
PERSONAL_MARKERS = re.compile(
    r"\b(result|results|score|scores|review|reviewed|referral|referrals|plan|"
    r"next step|check-in|checkin|record|records|history|status|saved|submitted)\b"
    r"|\b(my|our)\s+(\w+'?s?\s+)?(screening|assessment|answers|observation|"
    r"baseline|profile|appointment)\b",
    re.IGNORECASE,
)
ARABIC_PERSONAL = ("نتيجتي", "خطوتي", "طفلي", "ابني", "ابنتي", "حالتي", "خطتي", "إحالتي", "نتيجة")


def is_personal_question(message: str) -> bool:
    if PERSONAL_MARKERS.search(message):
        return True
    return any(marker in message for marker in ARABIC_PERSONAL)


TOPICS: list[dict] = [
    {
        "key": "sleep",
        "terms": ("sleep", "insomnia", "nap", "snor", "نوم", "النوم"),
        "en": (
            "Sleep gives the brain time to rest and to consolidate memories. "
            "Most adults do best with 7 to 9 hours a night. Helpful habits "
            "include a regular bedtime, a dark and quiet room, and less "
            "caffeine and screen use in the evening. Loud snoring with pauses "
            "in breathing, or daytime sleepiness, is worth mentioning to a "
            "healthcare professional. For young children, regular routines "
            "and enough sleep support mood, attention and growth."
        ),
        "ar": (
            "يمنح النوم الدماغ وقتاً للراحة وتثبيت الذكريات. يحتاج معظم البالغين "
            "إلى 7 إلى 9 ساعات ليلاً. يساعد وقت نوم منتظم وغرفة هادئة ومظلمة وتقليل "
            "الكافيين والشاشات مساءً. الشخير العالي مع توقف التنفس أو النعاس نهاراً "
            "يستحق النقاش مع مختص صحي."
        ),
    },
    {
        "key": "activity",
        "terms": ("exercise", "walk", "activity", "physical", "sport", "رياضة", "مشي", "نشاط"),
        "en": (
            "Regular physical activity supports blood flow to the brain, mood "
            "and sleep. A common public-health guide for adults is about 150 "
            "minutes of moderate activity a week, such as brisk walking, plus "
            "some strength and balance exercises. Start gently and build up. "
            "If you have a heart condition, joint problems or a history of "
            "falls, ask a healthcare professional what is safe for you."
        ),
        "ar": (
            "يدعم النشاط البدني المنتظم تدفق الدم إلى الدماغ والمزاج والنوم. "
            "الإرشاد الشائع للبالغين حوالي 150 دقيقة أسبوعياً من النشاط المعتدل مثل "
            "المشي السريع، مع تمارين للقوة والتوازن. ابدأ تدريجياً واستشر مختصاً "
            "صحياً إذا كانت لديك حالة قلبية أو مشاكل في المفاصل."
        ),
    },
    {
        "key": "hearing",
        "terms": ("hearing", "hear", "deaf", "ear", "سمع", "السمع"),
        "en": (
            "Hearing matters for brain health because it keeps people engaged "
            "in conversation and daily life. Hearing loss is common with age "
            "and is often gradual. A hearing test is simple and painless, and "
            "hearing aids or other support can help. Difficulty following "
            "conversations, especially in noisy places, is a good reason to "
            "ask for a hearing check."
        ),
        "ar": (
            "السمع مهم لصحة الدماغ لأنه يبقي الشخص متواصلاً مع الآخرين. فقدان السمع "
            "شائع مع العمر وغالباً تدريجي. فحص السمع بسيط وغير مؤلم، وقد تساعد "
            "السماعات. صعوبة متابعة الحديث في الأماكن المزدحمة سبب جيد لطلب فحص."
        ),
    },
    {
        "key": "vision",
        "terms": ("vision", "eye", "see", "glasses", "sight", "نظر", "بصر", "عين"),
        "en": (
            "Good vision supports reading, moving around safely and staying "
            "active. Regular eye checks can find problems such as cataracts "
            "or glaucoma early, many of which are treatable. Up-to-date "
            "glasses and good lighting at home also help."
        ),
        "ar": (
            "يساعد النظر الجيد على القراءة والحركة بأمان والبقاء نشطاً. فحص العين "
            "المنتظم يكشف مبكراً مشكلات مثل الماء الأبيض أو الأزرق، وكثير منها قابل "
            "للعلاج. النظارات المناسبة والإضاءة الجيدة تساعد أيضاً."
        ),
    },
    {
        "key": "blood_pressure",
        "terms": ("blood pressure", "hypertension", "bp", "ضغط الدم", "الضغط"),
        "en": (
            "Blood pressure that stays high over many years can affect the "
            "small blood vessels in the brain. Knowing your numbers, taking "
            "prescribed medicine as directed, reducing salt, staying active "
            "and not smoking all help. Only a healthcare professional can "
            "decide whether a reading needs treatment."
        ),
        "ar": (
            "ارتفاع ضغط الدم لسنوات طويلة قد يؤثر في الأوعية الدموية الصغيرة في "
            "الدماغ. معرفة قراءاتك، وأخذ الدواء الموصوف، وتقليل الملح، والنشاط، "
            "وعدم التدخين كلها مفيدة. المختص الصحي وحده يقرر إن كانت القراءة تحتاج علاجاً."
        ),
    },
    {
        "key": "social",
        "terms": ("social", "lonely", "loneliness", "friends", "isolat", "وحدة", "اجتماعي"),
        "en": (
            "Staying socially connected keeps the brain active and supports "
            "mood. Regular contact with family and friends, community or "
            "faith groups, volunteering, or learning something new with "
            "others can all help. If you feel lonely most of the time, it is "
            "worth talking about with someone you trust or a professional."
        ),
        "ar": (
            "التواصل الاجتماعي يبقي الدماغ نشطاً ويدعم المزاج. اللقاء المنتظم مع "
            "العائلة والأصدقاء، والأنشطة المجتمعية، والتطوع، أو تعلم شيء جديد مع "
            "الآخرين كلها مفيدة."
        ),
    },
    {
        "key": "mood",
        "terms": ("mood", "stress", "anxiety", "anxious", "sad", "depress", "مزاج", "توتر", "قلق", "حزن"),
        "en": (
            "Mood and stress affect concentration, memory and sleep. Regular "
            "activity, daylight, routine, social contact and talking about how "
            "you feel can help. If low mood or worry lasts more than two "
            "weeks or makes daily life hard, please speak to a healthcare "
            "professional. If you ever feel unsafe, contact emergency services."
        ),
        "ar": (
            "يؤثر المزاج والتوتر في التركيز والذاكرة والنوم. النشاط والضوء الطبيعي "
            "والروتين والتواصل والحديث عن المشاعر قد يساعد. إذا استمر الحزن أو القلق "
            "أكثر من أسبوعين، تحدث مع مختص صحي. وإذا شعرت بعدم الأمان اتصل بالطوارئ."
        ),
    },
    {
        "key": "memory",
        "terms": ("memory", "forget", "dementia", "alzheimer", "cognitive", "ذاكرة", "نسيان", "خرف", "الزهايمر"),
        "en": (
            "Occasional forgetfulness, such as misplacing keys, is common at "
            "every age. Changes that are new, getting worse, or affecting "
            "daily tasks are worth discussing with a healthcare professional, "
            "because many causes, such as poor sleep, low mood, hearing loss, "
            "medicines or vitamin deficiencies, can be treated. Only a "
            "qualified professional can assess memory; Nura cannot."
        ),
        "ar": (
            "النسيان العابر مثل نسيان مكان المفاتيح شائع في كل الأعمار. التغيّرات "
            "الجديدة أو المتزايدة أو التي تؤثر في المهام اليومية تستحق النقاش مع مختص "
            "صحي، لأن أسباباً كثيرة مثل قلة النوم أو المزاج أو ضعف السمع قابلة للعلاج. "
            "المختص المؤهل وحده يقيّم الذاكرة."
        ),
    },
    {
        "key": "nutrition",
        "terms": ("diet", "food", "eat", "nutrition", "vitamin", "غذاء", "طعام", "أكل"),
        "en": (
            "A balanced diet with vegetables, fruit, whole grains, fish, nuts "
            "and olive oil, and less salt, sugar and processed food, supports "
            "heart and brain health. Drinking enough water matters too. For "
            "children, follow your healthcare professional's advice on "
            "feeding for their age."
        ),
        "ar": (
            "النظام الغذائي المتوازن بالخضار والفواكه والحبوب الكاملة والسمك "
            "والمكسرات وزيت الزيتون، مع تقليل الملح والسكر، يدعم صحة القلب والدماغ."
        ),
    },
    {
        "key": "milestones",
        "terms": ("milestone", "develop", "crawl", "walk", "talk", "speech", "word", "babbl", "نمو", "مراحل", "كلام", "نطق"),
        "en": (
            "Children develop skills in movement, communication, social "
            "interaction and thinking, each at their own pace within a broad "
            "range. Talking, reading, singing and playing together every day "
            "supports development. If a child loses a skill they had, or you "
            "are worried about how they move, hear, see, talk or play, speak "
            "to a healthcare professional. You do not need to wait for a "
            "scheduled check."
        ),
        "ar": (
            "يطوّر الأطفال مهارات الحركة والتواصل والتفاعل والتفكير كلٌّ بوتيرته. "
            "الحديث والقراءة والغناء واللعب يومياً يدعم النمو. إذا فقد الطفل مهارة "
            "كان يملكها أو كنت قلقاً، تحدث مع مختص صحي دون انتظار الموعد."
        ),
    },
    {
        "key": "screen_time",
        "terms": ("screen", "tablet", "phone", "tv", "television", "شاشة", "شاشات"),
        "en": (
            "For young children, real-world play and talking with caregivers "
            "matter most for development. Many public-health bodies advise "
            "avoiding screens for babies apart from video calls, and keeping "
            "screen time short and shared with an adult for toddlers and "
            "preschool children."
        ),
        "ar": (
            "للأطفال الصغار، اللعب الحقيقي والحديث مع مقدمي الرعاية هما الأهم للنمو. "
            "يُنصح بتجنب الشاشات للرضّع عدا مكالمات الفيديو، وتقليلها ومشاركتها مع "
            "شخص بالغ للأطفال الأكبر."
        ),
    },
    {
        "key": "screening",
        "terms": ("what is screening", "screening mean", "why screen", "diagnos", "فحص", "تشخيص"),
        "en": (
            "Screening is a short check that helps spot when something may "
            "need a closer look. It is not a diagnosis. In VitaBridge, a "
            "healthcare professional reviews what you submit and decides "
            "whether any follow-up is needed."
        ),
        "ar": (
            "الفحص المبدئي خطوة قصيرة تساعد في معرفة ما إذا كان أمر ما يحتاج نظرة "
            "أقرب. ليس تشخيصاً. في VitaBridge يراجع مختص صحي ما ترسله ويقرر إن كانت "
            "هناك حاجة لمتابعة."
        ),
    },
]

CLOSING = {
    "en": (
        "This is general information, not medical advice for you personally. "
        "A healthcare professional can tell you what applies to you."
    ),
    "ar": "هذه معلومات عامة وليست نصيحة طبية شخصية. المختص الصحي يحدد ما ينطبق عليك.",
}


def match_topic(message: str) -> Optional[dict]:
    lowered = message.lower()
    best, best_hits = None, 0
    for topic in TOPICS:
        hits = sum(1 for term in topic["terms"] if term in lowered)
        if hits > best_hits:
            best, best_hits = topic, hits
    return best


def education_reply(message: str, language: str) -> Optional[str]:
    topic = match_topic(message)
    if not topic:
        return None
    lang = "ar" if language == "ar" else "en"
    return f"{topic[lang]}\n\n{CLOSING[lang]}"
