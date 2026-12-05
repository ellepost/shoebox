"""Generates the fictional Brightwater Ltd demo documents in demo/. Run: python3 scripts/make-demo-files.py"""
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

OUT = Path(__file__).resolve().parent.parent / "demo"
OUT.mkdir(exist_ok=True)

def font(size, bold=False):
    for p in [f"/usr/share/fonts/truetype/dejavu/DejaVuSans{'-Bold' if bold else ''}.ttf"]:
        try:
            return ImageFont.truetype(p, size)
        except OSError:
            pass
    return ImageFont.load_default()

def pdf(name, title, issuer, lines, footer):
    c = canvas.Canvas(str(OUT / name), pagesize=letter)
    w, h = letter
    c.setFont("Helvetica-Bold", 16); c.drawString(54, h - 60, issuer)
    c.setFont("Helvetica", 10); c.drawString(54, h - 76, "Fictional document for the Shoebox demo. Not a real institution.")
    c.setFont("Helvetica-Bold", 13); c.drawString(54, h - 110, title)
    y = h - 140
    for left, right in lines:
        c.setFont("Helvetica-Bold" if left.isupper() else "Helvetica", 11)
        c.drawString(54, y, left)
        if right: c.drawRightString(w - 54, y, right)
        y -= 20
    c.setFont("Helvetica-Oblique", 9); c.drawString(54, 50, footer)
    c.save()

pdf("bank-statement-oct-2026.pdf", "Business Chequing Statement", "Harbourline Credit Union",
    [("Account holder", "Brightwater Ltd"), ("Account number", "****-***-4417"), ("Statement period", "October 1, 2026 - October 31, 2026"), ("", ""),
     ("Opening balance  2026-10-01", "$51,902.18"), ("2026-10-03  Deposit - client receipts", "$12,450.00"), ("2026-10-07  Payroll", "-$15,537.50"),
     ("2026-10-15  Cheque #1042", "-$340.00"), ("2026-10-21  Supplier payment", "-$2,180.36"), ("2026-10-28  Deposit", "$1,581.00"), ("", ""),
     ("CLOSING BALANCE  2026-10-31", "$47,875.32")],
    "Page 1 of 1")
pdf("payroll-summary-fy2026.pdf", "Payroll Summary: November 1, 2025 to October 31, 2026", "Maplestone Payroll Services",
    [("Employer", "Brightwater Ltd"), ("Pay periods", "26"), ("Employees", "4"), ("", ""), ("Regular earnings", "$171,250.00"), ("Overtime", "$9,600.00"),
     ("Vacation pay", "$5,600.00"), ("", ""), ("TOTAL GROSS WAGES", "$186,450.00"), ("CPP (employer)", "$9,846.00"), ("EI (employer)", "$4,102.00")],
    "Year-end payroll register summary")
pdf("gst-return-fy2026.pdf", "GST/HST Return Summary: reporting period 2025-11-01 to 2026-10-31", "Brightwater Ltd (prepared from filed returns)",
    [("Business number", "000000000RT0001 (fictional)"), ("Line 101  Sales and other revenue", "$412,300.00"), ("Line 105  GST/HST collected", "$20,615.00"),
     ("Line 108  Input tax credits", "$12,780.50"), ("", ""), ("LINE 109  NET TAX", "$7,834.50")],
    "Summary of GST/HST returns for the fiscal year")

# Photo-style invoice
W, H = 1100, 1400
img = Image.new("RGB", (W, H), (236, 232, 222))
paper = Image.new("RGB", (900, 1200), (252, 251, 247))
d = ImageDraw.Draw(paper)
d.text((60, 60), "NORTHFORGE EQUIPMENT CO.", font=font(40, True), fill=(30, 30, 30))
d.text((60, 115), "Fictional supplier for demo use", font=font(20), fill=(90, 90, 90))
d.text((60, 190), "INVOICE #NF-20931", font=font(30, True), fill=(30, 30, 30))
d.text((60, 240), "Date: 2026-06-14", font=font(26), fill=(30, 30, 30))
d.text((60, 280), "Bill to: Brightwater Ltd", font=font(26), fill=(30, 30, 30))
rows = [("Commercial pressure washer, model PW-900", "$3,450.00"), ("Hose and nozzle kit", "$450.00"), ("Delivery and setup", "$300.00")]
y = 380
d.line((60, y - 20, 840, y - 20), fill=(120, 120, 120), width=2)
for a, b in rows:
    d.text((60, y), a, font=font(24), fill=(30, 30, 30)); d.text((680, y), b, font=font(24), fill=(30, 30, 30)); y += 50
d.line((60, y, 840, y), fill=(120, 120, 120), width=2); y += 30
for a, b, bold in [("Subtotal", "$4,200.00", False), ("GST 5%", "$210.00", False), ("TOTAL", "$4,410.00", True)]:
    d.text((480, y), a, font=font(28, bold), fill=(30, 30, 30)); d.text((680, y), b, font=font(28, bold), fill=(30, 30, 30)); y += 48
d.text((60, 1080), "Thank you for your business. Paid by cheque.", font=font(22), fill=(80, 80, 80))
paper = paper.rotate(-3, expand=True, fillcolor=(236, 232, 222))
img.paste(paper, (70, 70))
img = img.filter(ImageFilter.GaussianBlur(0.6))
img.save(OUT / "equipment-invoice.png")

# Blurry, cropped photo
blur = Image.open(OUT / "equipment-invoice.png").crop((250, 300, 1100, 1000)).resize((850, 700))
blur = blur.filter(ImageFilter.GaussianBlur(9))
dd = ImageDraw.Draw(blur)
dd.rectangle((0, 0, 850, 120), fill=(40, 36, 30))
blur.save(OUT / "blurry-photo.png")

# Old NOA (2024)
noa = Image.new("RGB", (1000, 1300), (250, 250, 248))
d = ImageDraw.Draw(noa)
d.rectangle((0, 0, 1000, 110), fill=(38, 54, 84))
d.text((40, 30), "Canada Revenue Agency (fictional demo)", font=font(32, True), fill=(255, 255, 255))
d.text((40, 160), "NOTICE OF ASSESSMENT", font=font(40, True), fill=(20, 20, 20))
for i, (a, b) in enumerate([("Corporation", "Brightwater Ltd"), ("Tax year end", "2024-10-31"), ("Date issued", "2025-03-18"), ("Taxable income", "$61,240.00"), ("Total tax assessed", "$5,511.60"), ("Balance", "$0.00")]):
    d.text((40, 260 + i * 60), a, font=font(28), fill=(40, 40, 40)); d.text((520, 260 + i * 60), b, font=font(28, True), fill=(20, 20, 20))
d.text((40, 720), "We assessed your return for the tax year ending October 31, 2024.", font=font(24), fill=(60, 60, 60))
noa.save(OUT / "noa-2024.png")
print("wrote", sorted(p.name for p in OUT.iterdir()))
