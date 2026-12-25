import re

MONTH_NAMES = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
UNITS = {"m": 1_000_000, "tr": 1_000_000, "k": 1_000}


def money(amount):
    if amount == 0:
        return "0"
    sign = "−" if amount < 0 else ""
    amount = abs(amount)
    if amount >= 1_000_000_000:
        text = f"{amount / 1_000_000_000:.1f}".removesuffix(".0")
        return f"{sign}{text}B"
    if amount >= 100_000_000:
        return f"{sign}{round(amount / 1_000_000)}M"
    if amount >= 1_000_000:
        text = f"{amount / 1_000_000:.1f}".removesuffix(".0")
        return f"{sign}{text}M"
    return f"{sign}{round(amount / 1_000)}k"


def usd(amount):
    if amount < 0.5:
        return "<$1" if amount > 0 else "$0"
    if amount < 100:
        return f"${amount:.0f}"
    step = 10 ** (len(str(round(amount))) - 2)
    return f"${round(amount / step) * step:,}"


def money_range(pair):
    low, high = pair
    if low == high:
        return money(low)
    low_text, high_text = money(low), money(high)
    if low_text[-1] == high_text[-1]:
        return f"{low_text[:-1]}–{high_text}"
    return f"{low_text}–{high_text}"


def month_name(month):
    return MONTH_NAMES[int(month.split("-")[1]) - 1]


def label(key):
    return key.replace("_", " ")


def table(header, rows, left=(0,)):
    widths = [max(len(str(c)) for c in column) for column in zip(header, *rows)]
    out = []
    for row in [header, *rows]:
        cells = [str(c).ljust(w) if i in left else str(c).rjust(w) for i, (c, w) in enumerate(zip(row, widths))]
        out.append("  ".join(cells).rstrip())
    return "\n".join(out)


def amount(text):
    text = text.strip().lower().replace(" ", "")
    match = re.fullmatch(r"(-?\d+(?:[.,]\d+)?)(m|tr|k)", text)
    if match:
        return round(float(match[1].replace(",", ".")) * UNITS[match[2]])
    if re.fullmatch(r"-?\d{1,3}([.,]\d{3})+", text):
        return int(re.sub(r"[.,]", "", text))
    if not re.fullmatch(r"-?\d+", text):
        raise ValueError(f"can't read {text!r} as an amount, type it as 3m, 900k or 3.200.000")
    return int(text)


def length(minutes):
    whole, rest = divmod(round(minutes), 60)
    return f"{whole}h {rest}m" if whole and rest else f"{whole}h" if whole else f"{rest}m"


def clock(minutes):
    whole, rest = divmod(round(minutes), 60)
    return f"{whole % 24}:{rest:02d}"


def duration(text):
    text = text.strip().lower().replace(" ", "")
    match = re.fullmatch(r"(?:(\d+(?:\.\d+)?)h)?(?:(\d+)m?)?", text)
    if re.fullmatch(r"\d+(?:\.\d+)?", text):
        return float(text)
    if not text or not match or not any(match.groups()):
        raise ValueError(f"not a duration: {text!r}, try 1.5, 2h, 90m or 1h30")
    whole, minutes = match.groups()
    return float(whole or 0) + int(minutes or 0) / 60
