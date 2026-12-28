"""Synthetic fixture; no book content. Requires ReportLab, fontTools, Noto and Liberation fonts."""
from pathlib import Path
from tempfile import TemporaryDirectory
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as ReportLabFont
from fontTools.ttLib import TTFont

with TemporaryDirectory() as tmp:
    font = TTFont('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf')
    for record in font['name'].names:
        if record.nameID in (1, 4, 6, 16):
            record.string = 'Preeti-TestFixture'.encode(record.getEncoding())
    legacy = Path(tmp) / 'legacy.ttf'
    font.save(legacy)
    pdfmetrics.registerFont(ReportLabFont('FixtureLegacy', str(legacy)))
    # An anonymous/subset font is common in real educational PDFs. It still
    # encodes Nepali as Latin characters, but its name doesn't reveal that.
    for record in font['name'].names:
        if record.nameID in (1, 4, 6, 16):
            record.string = 'BookBody-TestFixture'.encode(record.getEncoding())
    unknown = Path(tmp) / 'anonymous.ttf'
    font.save(unknown)
    pdfmetrics.registerFont(ReportLabFont('FixtureAnonymous', str(unknown)))
    pdfmetrics.registerFont(ReportLabFont('FixtureUnicode', '/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf'))
    pdf = canvas.Canvas(str(Path(__file__).with_name('nepali-selection.pdf')), pagesize=(400, 560), invariant=1)
    pdf.setFillColorRGB(.9, .2, .1)
    pdf.rect(0, 0, 400, 100, fill=1, stroke=0)
    pdf.setFillColorRGB(0, 0, 0)
    pdf.setFont('Helvetica', 21)
    pdf.drawString(30, 480, 'English text café')
    pdf.setFont('FixtureUnicode', 21)
    pdf.drawString(30, 420, 'नेपाल शिक्षा नमस्ते')
    # Fake legacy font name with ASCII glyphs, not an actual Preeti font.
    # Tests font identification and decoding independent of visual shaping.
    pdf.setFont('FixtureLegacy', 21)
    pdf.drawString(30, 360, 'g]kfn lzIff')
    pdf.setFont('FixtureAnonymous', 21)
    pdf.drawString(30, 310, 'g]kfn sljtfdf')
    pdf.drawString(30, 270, 'sljtfdf')
    pdf.setFont('FixtureLegacy', 21)
    pdf.drawString(30, 230, 'æcfdfÆ …5f]/fÚ')
    pdf.setFont('FixtureUnicode', 21)
    pdf.drawString(30, 185, '“नेपाल” ‘शिक्षा’')
    pdf.save()
