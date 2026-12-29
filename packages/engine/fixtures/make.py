"""Makes the bank statements the tests read. Every name and number is made up.
Run: uv run --no-project --with reportlab python make.py"""
from reportlab.lib import pdfencrypt
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

W, H = A4
ROWS = [  # day, details (lines), reference, out, in
    ("01", ["UPI-GUPTA STORES-gupta@okbank", "987654321012-PAYMENT FROM PHONE"], "0000987654321012", 2450.00, 0),
    ("02", ["NEFT CR-MEERA TRADERS", "INV 2041"], "N092270001", 0, 125000.00),
    ("02", ["ATM WDL MALL ROAD LUDHIANA"], "004512", 10000.00, 0),
    ("05", ["ACH D- INSURANCE PREMIUM", "POLICY 88/2027"], "ACH8821", 5312.75, 0),
    ("09", ["IMPS-SAI PROVISION & SONS", "RENT FOR APRIL"], "609912345678", 0, 18500.50),
    ("14", ["CHQ PAID-ANAND MART"], "000123", 42000.00, 0),
    ("21", ["UPI-KHAN HARDWARE-khan@okbank"], "987654329999", 999.00, 0),
    ("30", ["INTEREST PAID TILL 30-APR-2027"], "", 0, 412.00),
]
START = 100000.00
inr = lambda n: (lambda s: s)(fmt(n))
def fmt(n):
    whole, dec = f"{n:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    parts = []
    while len(head) > 2: parts.insert(0, head[-2:]); head = head[:-2]
    if head: parts.insert(0, head)
    return ",".join([*parts, tail]) + "." + dec

def make(name, cols, date, cells, *, order=1, per_page=5, repeat_head=True, lock=None, title="STATEMENT OF ACCOUNT"):
    c = canvas.Canvas(name, pagesize=A4, encrypt=pdfencrypt.StandardEncryption(lock) if lock else None)
    c.setAuthor("made up"); bal = START; rows = []
    for r in ROWS:
        bal = round(bal - r[3] + r[4], 2); rows.append((*r, bal))
    rows = rows[::order]
    def head(y):
        c.setFont("Helvetica-Bold", 8)
        for text, x, right in cols:
            for i, line in enumerate(text.split("\n")):
                (c.drawRightString if right else c.drawString)(x, y - i * 9, line)
        return y - 26
    c.setFont("Helvetica-Bold", 12); c.drawString(40, H - 50, "EXAMPLE BANK LIMITED")
    c.setFont("Helvetica", 8)
    c.drawString(40, H - 66, "Account Name : MADE UP TRADERS"); c.drawString(330, H - 66, "Statement From : 01/04/2027 To : 30/04/2027")
    c.drawString(40, H - 78, "Account No : 00000000001234"); c.drawString(330, H - 78, "Date of issue : 02/05/2027")
    c.drawString(40, H - 96, title); y = head(H - 130)
    for n, row in enumerate(rows):
        if n and n % per_page == 0:
            c.setFont("Helvetica", 7); c.drawString(40, 60, f"Page {n // per_page} of 2"); c.drawString(40, 48, "This is a computer generated statement 12,345.00")
            c.showPage(); y = head(H - 60) if repeat_head else H - 60
        c.setFont("Helvetica", 8)
        lines = cells(date(row[0]), row)
        for col, value in zip(cols, lines):
            for i, line in enumerate(value if isinstance(value, list) else [value]):
                (c.drawRightString if col[2] else c.drawString)(col[1], y - i * 9, line)
        y -= 12 + 9 * len(row[1])
    c.setFont("Helvetica-Bold", 8); c.drawString(40, y - 14, "STATEMENT SUMMARY :-")
    c.drawString(40, y - 26, "Opening Balance"); c.drawRightString(550, y - 26, fmt(START))
    c.save()

or_ = lambda n: fmt(n) if n else ""
make("wide.pdf", [("Date", 30, 0), ("Narration", 85, 0), ("Chq./Ref.No.", 270, 0), ("Value Dt", 350, 0), ("Withdrawal\nAmt.", 450, 1), ("Deposit\nAmt.", 510, 1), ("Closing\nBalance", 575, 1)],
     lambda d: f"{d}/04/27", lambda d, r: [d, r[1], r[2], d, or_(r[3]), or_(r[4]), fmt(r[5])])
make("named-month.pdf", [("Txn Date", 30, 0), ("Value\nDate", 85, 0), ("Description", 140, 0), ("Ref No./Cheque\nNo.", 300, 0), ("Debit", 430, 1), ("Credit", 500, 1), ("Balance", 570, 1)],
     lambda d: f"{int(d)} Apr 2027", lambda d, r: [d, d, r[1], r[2], or_(r[3]), or_(r[4]), fmt(r[5])], repeat_head=False)
make("one-amount.pdf", [("Sl. No.", 30, 0), ("Date", 65, 0), ("Description", 130, 0), ("Chq / Ref number", 310, 0), ("Amount", 470, 1), ("Dr / Cr", 480, 0), ("Balance", 570, 1)],
     lambda d: f"{d}-04-2027", lambda d, r: ["1", d, r[1], r[2], fmt(r[3] or r[4]), "DR" if r[3] else "CR", fmt(r[5]) + " CR"], order=-1)
make("locked.pdf", [("Date", 30, 0), ("Particulars", 90, 0), ("Debit", 420, 1), ("Credit", 490, 1), ("Balance", 570, 1)],
     lambda d: f"{d}-Apr-2027", lambda d, r: [d, r[1], or_(r[3]), or_(r[4]), fmt(r[5])], lock="MADE1234")
