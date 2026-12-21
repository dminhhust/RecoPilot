from __future__ import annotations

import math
import tempfile
import textwrap
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports" / "RecoPilot_Bao_cao_Phan_tich_Thiet_ke_He_thong.docx"
NAVY = "1F4E78"
PALE_BLUE = "EAF1F8"
PALE_GRAY = "F4F6F8"
MID_GRAY = "D9E0E8"
TEXT = "202124"
MUTED = "59636F"
FONT_PATH = Path("C:/Windows/Fonts/arial.ttf")


def font(size: int, bold: bool = False):
    candidates = [
        Path("C:/Windows/Fonts/arialbd.ttf") if bold else FONT_PATH,
        Path("C:/Windows/Fonts/calibrib.ttf") if bold else Path("C:/Windows/Fonts/calibri.ttf"),
    ]
    for path in candidates:
        if path.exists():
            return ImageFont.truetype(str(path), size)
    return ImageFont.load_default()


def text_width(draw, value, selected_font):
    box = draw.textbbox((0, 0), value, font=selected_font)
    return box[2] - box[0]


def wrap_px(draw, value: str, selected_font, max_width: int):
    words = value.split()
    lines, current = [], ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if current and text_width(draw, candidate, selected_font) > max_width:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines


def centered_lines(draw, lines, center_x, top_y, selected_font, fill, gap=8):
    y = top_y
    for line in lines:
        w = text_width(draw, line, selected_font)
        box = draw.textbbox((0, 0), line, font=selected_font)
        h = box[3] - box[1]
        draw.text((center_x - w / 2, y), line, font=selected_font, fill=fill)
        y += h + gap
    return y


def box(draw, rect, title, body=None, fill="#EAF1F8", title_fill="#1F4E78", border="#6D8EAA"):
    x1, y1, x2, y2 = rect
    draw.rounded_rectangle(rect, radius=20, fill=fill, outline=border, width=3)
    selected_title = font(28, True)
    selected_body = font(22)
    title_lines = wrap_px(draw, title, selected_title, x2 - x1 - 36)
    title_height = sum((draw.textbbox((0, 0), line, font=selected_title)[3] + 8) for line in title_lines)
    body_lines = []
    if body:
        for item in body:
            body_lines.extend(wrap_px(draw, item, selected_body, x2 - x1 - 52))
    body_height = sum((draw.textbbox((0, 0), line, font=selected_body)[3] + 5) for line in body_lines)
    total = title_height + (18 if body_lines else 0) + body_height
    y = y1 + max(15, ((y2 - y1) - total) / 2)
    y = centered_lines(draw, title_lines, (x1 + x2) / 2, y, selected_title, title_fill, 7)
    if body_lines:
        y += 12
        centered_lines(draw, body_lines, (x1 + x2) / 2, y, selected_body, "#263238", 5)


def arrow(draw, start, end, color="#718096", width=4, head=14):
    draw.line([start, end], fill=color, width=width)
    angle = math.atan2(end[1] - start[1], end[0] - start[0])
    left = (end[0] - head * math.cos(angle - math.pi / 6), end[1] - head * math.sin(angle - math.pi / 6))
    right = (end[0] - head * math.cos(angle + math.pi / 6), end[1] - head * math.sin(angle + math.pi / 6))
    draw.polygon([end, left, right], fill=color)


def diagram_packages(folder: Path):
    image = Image.new("RGB", (1800, 1050), "white")
    d = ImageDraw.Draw(image)
    box(d, (590, 45, 1210, 175), "RecoPilot", ["Nền tảng SaaS gợi ý sản phẩm"])
    modules = [
        ((45, 310, 570, 520), "Identity và tenant", ["Tài khoản • cửa hàng • API key", "Vai trò và phạm vi truy cập"]),
        ((638, 310, 1163, 520), "Catalog", ["Sản phẩm • danh mục • nhập dữ liệu", "Widget và cấu hình cửa hàng"]),
        ((1230, 310, 1755, 520), "Customer và privacy", ["Consent • hồ sơ • sự kiện", "Rút consent và xóa dữ liệu"]),
        ((45, 700, 570, 910), "Recommendation", ["Popularity • content • collaborative", "Xếp hạng • lọc • cache"]),
        ((638, 700, 1163, 910), "Analytics và experiment", ["Attribution • CTR • doanh thu", "Phân nhóm và kết quả A/B"]),
        ((1230, 700, 1755, 910), "Operations và ML", ["Job • retention • health", "Python pipeline và artifact"]),
    ]
    for rect, title, body in modules:
        box(d, rect, title, body)
        target = ((rect[0] + rect[2]) / 2, rect[1])
        arrow(d, (900, 175), (target[0], target[1] - 12), width=3)
    image.save(folder / "functional_decomposition.png")
    return folder / "functional_decomposition.png"


def diagram_use_cases(folder: Path):
    image = Image.new("RGB", (1900, 1120), "white")
    d = ImageDraw.Draw(image)
    d.rounded_rectangle((385, 70, 1840, 1060), radius=12, outline="#607D8B", width=4, fill="#FBFCFE")
    d.text((440, 90), "Ranh giới hệ thống RecoPilot", font=font(30, True), fill="#1F4E78")
    actor_boxes = [
        ((35, 185, 320, 290), "Merchant owner"),
        ((35, 375, 320, 480), "Merchant staff"),
        ((35, 565, 320, 670), "Customer"),
        ((35, 755, 320, 860), "Nền tảng cửa hàng"),
        ((35, 945, 320, 1050), "Platform admin"),
    ]
    for rect, label in actor_boxes:
        box(d, rect, label, fill="#FFFFFF")
    use_cases = [
        ((455, 195, 1060, 315), "UC001  Tài khoản và phiên đăng nhập", ["Owner • staff • admin"]),
        ((1160, 195, 1765, 315), "UC002  Cửa hàng và API key", ["Owner"]),
        ((455, 385, 1060, 505), "UC003  Quản lý catalog", ["Owner • hệ thống tích hợp"]),
        ((1160, 385, 1765, 505), "UC004  Nhận gợi ý sản phẩm", ["Customer • SDK/widget"]),
        ((455, 575, 1060, 695), "UC005  Consent và sự kiện", ["Customer • hệ thống tích hợp"]),
        ((1160, 575, 1765, 695), "UC006–007  Analytics và A/B test", ["Owner • staff được cấp quyền"]),
        ((455, 765, 1060, 885), "UC008  Rút consent và xóa dữ liệu", ["Customer • owner theo chính sách"]),
        ((1160, 765, 1765, 885), "UC009  Nhập dữ liệu và xử lý nền", ["Owner • scheduler/worker"]),
    ]
    for rect, title, body in use_cases:
        box(d, rect, title, body, fill="#F2F7FB")
    links = [
        ((320, 237), (455, 255)), ((320, 237), (1160, 255)), ((320, 237), (455, 445)),
        ((320, 237), (1160, 635)), ((320, 237), (455, 825)), ((320, 237), (1160, 825)),
        ((320, 427), (1160, 635)), ((320, 617), (1160, 445)), ((320, 617), (455, 635)),
        ((320, 617), (455, 825)), ((320, 807), (455, 445)), ((320, 807), (455, 635)),
        ((320, 997), (455, 255)), ((320, 997), (1160, 825)),
    ]
    for a, b in links:
        d.line([a, b], fill="#9AA8B5", width=2)
    image.save(folder / "use_case_overview.png")
    return folder / "use_case_overview.png"


def diagram_layers(folder: Path):
    image = Image.new("RGB", (1750, 1130), "white")
    d = ImageDraw.Draw(image)
    d.text((80, 45), "Kiến trúc logic phân lớp", font=font(38, True), fill="#1F4E78")
    rows = [
        (150, "Presentation", "Merchant Dashboard  •  storefront  •  JavaScript SDK  •  recommendation widget"),
        (335, "API", "Shared dispatcher  •  REST routes  •  validation  •  authentication  •  authorization"),
        (520, "Business services", "Accounts  •  catalog  •  consent/events  •  recommendation  •  analytics/experiment  •  jobs"),
        (705, "Data access", "Scoped repositories  •  database adapters  •  catalog adapters  •  cache adapter"),
        (890, "Infrastructure", "SQLite / PostgreSQL  •  in-memory / Redis REST  •  Netlify functions  •  scheduled handlers"),
    ]
    for y, title, body in rows:
        box(d, (105, y, 1645, y + 135), title, [body])
    for y1, y2 in [(285, 335), (470, 520), (655, 705), (840, 890)]:
        arrow(d, (875, y1), (875, y2), width=4)
    d.text((110, 1050), "Pipeline Python huấn luyện ngoại tuyến xuất artifact cho module recommendation.", font=font(23), fill="#59636F")
    image.save(folder / "logical_architecture.png")
    return folder / "logical_architecture.png"


def diagram_deployment(folder: Path):
    image = Image.new("RGB", (1850, 1040), "white")
    d = ImageDraw.Draw(image)
    d.text((75, 35), "Kiến trúc triển khai mục tiêu và môi trường đã kiểm tra", font=font(36, True), fill="#1F4E78")
    box(d, (50, 250, 390, 430), "Trình duyệt", ["Dashboard • SDK • Widget"], fill="#FFFFFF")
    box(d, (510, 155, 1000, 350), "Netlify static frontend", ["Dashboard và storefront"])
    box(d, (510, 500, 1000, 720), "Netlify Functions", ["Shared API dispatcher", "Scheduled jobs / worker handlers"])
    box(d, (1160, 150, 1510, 350), "PostgreSQL", ["Tenant • catalog • events", "recommendations • analytics"])
    box(d, (1160, 500, 1510, 700), "Redis REST", ["Cache • rate limit"])
    box(d, (1500, 820, 1810, 1000), "Python pipeline", ["Offline train/evaluate", "Versioned artifact"])
    box(d, (50, 760, 500, 970), "Local Docker QA", ["Node 22 API replicas", "PostgreSQL 16 • Redis 7 REST"], fill="#F2F7FB")
    arrow(d, (390, 305), (510, 250))
    arrow(d, (750, 350), (750, 500))
    arrow(d, (1000, 575), (1160, 250))
    arrow(d, (1000, 625), (1160, 600))
    arrow(d, (1510, 890), (1000, 680))
    d.text((520, 810), "Netlify hosted runtime chưa được triển khai hoặc đo tải.", font=font(23), fill="#A33A2B")
    image.save(folder / "deployment_architecture.png")
    return folder / "deployment_architecture.png"


def diagram_recommendation_sequence(folder: Path):
    image = Image.new("RGB", (1900, 1260), "white")
    d = ImageDraw.Draw(image)
    d.text((55, 35), "Trình tự xử lý yêu cầu gợi ý", font=font(36, True), fill="#1F4E78")
    names = ["Widget / SDK", "API + Auth", "RecommendationService", "Cache", "PostgreSQL"]
    centers = [180, 535, 930, 1300, 1680]
    top = 145
    for x, name in zip(centers, names):
        d.rounded_rectangle((x - 145, top, x + 145, top + 95), radius=12, fill="#EAF1F8", outline="#6D8EAA", width=3)
        centered_lines(d, wrap_px(d, name, font(22, True), 255), x, top + 30, font(22, True), "#1F4E78", 5)
        d.line([(x, top + 95), (x, 1170)], fill="#A9B4BF", width=2)
    steps = [
        (245, 0, 1, "POST recommendations + widget/context"),
        (365, 1, 4, "Xác thực API key, resolve store scope"),
        (485, 1, 2, "Điều phối request và kiểm tra admission"),
        (605, 2, 3, "Đọc cache theo store/widget/version/context"),
        (745, 3, 2, "Cache miss: lấy dữ liệu candidate"),
        (845, 2, 4, "Catalog + lịch sử consented phù hợp"),
        (960, 2, 2, "Tính điểm, phân nhóm và lọc sản phẩm"),
        (1070, 2, 4, "Lưu recommendation và metadata"),
        (1165, 2, 0, "Trả JSON để widget hiển thị kết quả"),
    ]
    for y, a, b, label in steps:
        arrow(d, (centers[a], y), (centers[b], y), width=3, head=12)
        label_font = font(18)
        d.text((min(centers[a], centers[b]) + 8, y - 29), label, font=label_font, fill="#263238")
    image.save(folder / "recommendation_sequence.png")
    return folder / "recommendation_sequence.png"


def set_run_font(run, name="Arial", size=10.5, bold=None, color=TEXT):
    run.font.name = name
    run._element.get_or_add_rPr().rFonts.set(qn("w:ascii"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:hAnsi"), name)
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), name)
    run.font.size = Pt(size)
    run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold


def set_cell_shading(cell, fill):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)
    shd.set(qn("w:val"), "clear")


def set_cell_margins(cell, top=100, start=110, bottom=100, end=110):
    tc = cell._tc
    tc_pr = tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for m, value in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_borders(table, color=MID_GRAY, size="6"):
    tbl_pr = table._tbl.tblPr
    borders = tbl_pr.first_child_found_in("w:tblBorders")
    if borders is None:
        borders = OxmlElement("w:tblBorders")
        tbl_pr.append(borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = qn(f"w:{edge}")
        element = borders.find(tag)
        if element is None:
            element = OxmlElement(f"w:{edge}")
            borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def prevent_row_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    element = OxmlElement("w:cantSplit")
    tr_pr.append(element)


def mark_repeat_table_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    tbl_header = OxmlElement("w:tblHeader")
    tbl_header.set(qn("w:val"), "true")
    tr_pr.append(tbl_header)


def set_cell_text(cell, value, size=8.4, bold=False, color=TEXT, align=WD_ALIGN_PARAGRAPH.LEFT):
    cell.text = ""
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    set_cell_margins(cell)
    p = cell.paragraphs[0]
    p.alignment = align
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.line_spacing = 1.05
    run = p.add_run(str(value))
    set_run_font(run, size=size, bold=bold, color=color)


def add_table(doc, headers, rows, widths=None, font_size=8.4):
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table)
    if widths:
        for col, width in zip(table.columns, widths):
            col.width = Inches(width)
    for i, header in enumerate(headers):
        cell = table.rows[0].cells[i]
        set_cell_shading(cell, NAVY)
        set_cell_text(cell, header, size=font_size, bold=True, color="FFFFFF", align=WD_ALIGN_PARAGRAPH.CENTER)
        if widths:
            cell.width = Inches(widths[i])
    mark_repeat_table_header(table.rows[0])
    prevent_row_split(table.rows[0])
    for row_index, row in enumerate(rows):
        cells = table.add_row().cells
        prevent_row_split(table.rows[-1])
        for i, value in enumerate(row):
            if row_index % 2 == 1:
                set_cell_shading(cells[i], PALE_GRAY)
            if widths:
                cells[i].width = Inches(widths[i])
            center = (len(headers) == 2 and i == 0) or (len(headers) > 2 and i == 0 and len(str(value)) < 14)
            set_cell_text(cells[i], value, size=font_size, bold=(i == 0 and len(headers) > 2), align=WD_ALIGN_PARAGRAPH.CENTER if center else WD_ALIGN_PARAGRAPH.LEFT)
    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_after = Pt(2)
    spacer.paragraph_format.space_before = Pt(1)
    return table


def add_body(doc, text, bold_lead=None, align=WD_ALIGN_PARAGRAPH.JUSTIFY, after=6, before=0):
    p = doc.add_paragraph(style="Normal")
    p.alignment = align
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.line_spacing = 1.12
    if bold_lead and text.startswith(bold_lead):
        first = p.add_run(bold_lead)
        set_run_font(first, bold=True)
        rest = p.add_run(text[len(bold_lead):])
        set_run_font(rest)
    else:
        run = p.add_run(text)
        set_run_font(run)
    return p


def add_bullets(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.left_indent = Inches(0.28)
        p.paragraph_format.first_line_indent = Inches(-0.16)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing = 1.08
        run = p.add_run(item)
        set_run_font(run)


def add_numbered(doc, items):
    for item in items:
        p = doc.add_paragraph(style="List Number")
        p.paragraph_format.left_indent = Inches(0.32)
        p.paragraph_format.first_line_indent = Inches(-0.18)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing = 1.08
        run = p.add_run(item)
        set_run_font(run)


def heading(doc, text, level=2):
    p = doc.add_paragraph(style=f"Heading {level}")
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.space_before = Pt(12 if level == 2 else 8)
    p.paragraph_format.space_after = Pt(5)
    r = p.add_run(text)
    set_run_font(r, size={1: 18, 2: 14, 3: 11.5}[level], bold=True, color="000000")
    return p


def caption(doc, text):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(text)
    set_run_font(r, size=8.5, color=MUTED)


def figure(doc, path, caption_text, alt, width=6.45):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_together = True
    inline = p.add_run().add_picture(str(path), width=Inches(width))
    inline._inline.docPr.set("descr", alt)
    caption(doc, caption_text)


def add_use_case(doc, code, title, actor, pre, flow, alternates, post):
    if code == "UC001":
        doc.add_page_break()
    heading(doc, f"{code}  {title}", 3)
    rows = [
        ("Tác nhân", actor),
        ("Tiền điều kiện", pre),
        ("Luồng chính", flow),
        ("Luồng thay thế", alternates),
        ("Hậu điều kiện", post),
    ]
    add_table(doc, ["Trường", "Đặc tả"], rows, [1.22, 5.28], font_size=8.5)


def configure_styles(doc):
    for section in doc.sections:
        section.page_width = Inches(8.5)
        section.page_height = Inches(11)
        section.top_margin = Inches(0.72)
        section.bottom_margin = Inches(0.72)
        section.left_margin = Inches(0.82)
        section.right_margin = Inches(0.82)
        section.header_distance = Inches(0.34)
        section.footer_distance = Inches(0.35)
        section.different_first_page_header_footer = True
    normal = doc.styles["Normal"]
    normal.font.name = "Arial"
    normal._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
    normal._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = RGBColor.from_string(TEXT)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.12
    normal.paragraph_format.first_line_indent = Inches(0.22)
    for style_name, size in (("Title", 27), ("Subtitle", 16), ("Heading 1", 18), ("Heading 2", 14), ("Heading 3", 11.5)):
        style = doc.styles[style_name]
        style.font.name = "Arial"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string("000000")
        if style_name.startswith("Heading"):
            style.font.bold = True
            style.paragraph_format.keep_with_next = True
            style.paragraph_format.space_before = Pt(10 if style_name != "Heading 1" else 0)
            style.paragraph_format.space_after = Pt(5)
        p_pr = style._element.get_or_add_pPr()
        p_bdr = p_pr.find(qn("w:pBdr"))
        if p_bdr is not None:
            p_pr.remove(p_bdr)
    for name in ("List Bullet", "List Number"):
        style = doc.styles[name]
        style.font.name = "Arial"
        style._element.rPr.rFonts.set(qn("w:ascii"), "Arial")
        style._element.rPr.rFonts.set(qn("w:hAnsi"), "Arial")
        style.font.size = Pt(10.5)


def add_footer(section):
    footer = section.footer
    p = footer.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run("RecoPilot  |  Báo cáo phân tích thiết kế")
    set_run_font(r, size=8, color=MUTED)


def add_chapter(doc, title):
    p = doc.add_paragraph(style="Heading 1")
    p.paragraph_format.page_break_before = True
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(12)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(title)
    set_run_font(r, size=18, bold=True, color="000000")


def build():
    with tempfile.TemporaryDirectory(prefix="recopilot_docx_assets_") as tmp:
        assets = Path(tmp)
        diagrams = {
            "packages": diagram_packages(assets),
            "usecases": diagram_use_cases(assets),
            "layers": diagram_layers(assets),
            "deployment": diagram_deployment(assets),
            "sequence": diagram_recommendation_sequence(assets),
        }

        doc = Document()
        configure_styles(doc)
        for section in doc.sections:
            add_footer(section)
        doc.core_properties.title = "Báo cáo phân tích thiết kế hệ thống RecoPilot"
        doc.core_properties.subject = "Bài tập lớn môn Phân tích thiết kế hệ thống"
        doc.core_properties.author = "RecoPilot Project"
        doc.core_properties.keywords = "RecoPilot, phân tích, thiết kế, hệ thống, recommendation"

        # Cover page
        p = doc.add_paragraph()
        p.paragraph_format.space_after = Pt(52)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r = p.add_run("BÁO CÁO BÀI TẬP LỚN MÔN HỌC")
        set_run_font(r, size=14, bold=True, color=NAVY)
        p = doc.add_paragraph(style="Title")
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(10)
        r = p.add_run("Phân tích thiết kế hệ thống RecoPilot")
        set_run_font(r, size=27, bold=True, color="000000")
        p = doc.add_paragraph(style="Subtitle")
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_after = Pt(26)
        r = p.add_run("Nền tảng SaaS gợi ý sản phẩm cá nhân hóa cho thương mại điện tử")
        set_run_font(r, size=15, color=MUTED)
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(110)
        r = p.add_run("Báo cáo gồm phân tích nghiệp vụ, yêu cầu, thiết kế, triển khai,\nthử nghiệm và đánh giá dựa trên bằng chứng trong repository")
        set_run_font(r, size=11, color=TEXT)
        p = doc.add_paragraph()
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(90)
        r = p.add_run("Ngày tổng hợp 06 tháng 12 năm 2026")
        set_run_font(r, size=10, color=MUTED)

        # Summary and contents
        doc.add_page_break()
        heading(doc, "Tóm tắt kết quả", 1)
        add_body(doc, "RecoPilot là nguyên mẫu SaaS đa tenant cung cấp API và widget gợi ý sản phẩm, dashboard cho merchant, theo dõi sự kiện có consent, analytics và thử nghiệm A/B. Báo cáo tổng hợp thiết kế và kết quả kiểm tra trên mã nguồn hiện có.")
        add_body(doc, "Các luồng chức năng cục bộ đã kiểm tra đạt: Node test gần nhất có 31/31 test thành công, Python test có 23/23 test thành công, kiểm thử trình duyệt độc lập đạt 20/20 tiêu chí và Netlify CLI offline đạt 9/9 tiêu chí. Bộ đánh giá UCI giữ mô hình repeat vì ứng viên không vượt baseline. Thử nghiệm tải cục bộ với 3–8 API replica trả 100% HTTP 200 qua mức 5.000 yêu cầu đồng thời và hoàn tất soak 500 req/s trong 60 giây.")
        add_body(doc, "Các kết quả không chứng minh hệ thống đã sẵn sàng production. Mục tiêu p95 dưới 500 ms chỉ đạt ở mức 100 yêu cầu đồng thời trong sweep 3–8 replica; tại 1.000 và 5.000 yêu cầu, p95 cao hơn mục tiêu. Netlify hosted chưa được triển khai, PostgreSQL row-level security chưa có, và một phần API/service vẫn truy vấn SQL trực tiếp. Các giới hạn này được giữ lại trong đánh giá.")
        caption(doc, "Bảng tóm tắt nghiệm thu theo phạm vi đã chạy")
        add_table(doc, ["Hạng mục", "Kết quả", "Căn cứ"], [
            ("Luồng chức năng và bảo mật cục bộ", "Đạt trong phạm vi đã kiểm tra", "31 Node tests; 20/20 browser checks; 9/9 Netlify CLI checks"),
            ("Mô hình gợi ý ngoại tuyến", "Không cải thiện so với baseline", "NDCG@10 = 0,2576; chênh lệch với repeat baseline = 0"),
            ("Tải 3–8 API replica", "100% HTTP 200 ở mức tải đã chọn", "Burst 100/1.000/5.000; soak 500 req/s × 60 giây"),
            ("Mục tiêu p95 < 500 ms", "Không đạt từ 1.000 request đồng thời", "p95 tại 1.000 là 762–1.320 ms; tại 5.000 là 2.761–4.064 ms"),
            ("Netlify hosted và vận hành production", "Chưa xác nhận", "Workspace chưa liên kết site; chưa có staging credentials"),
        ], [1.75, 1.7, 3.05], font_size=8.1)

        heading(doc, "Mục lục", 1)
        add_bullets(doc, [
            "Chương 1  Đặt vấn đề",
            "Chương 2  Phân tích nghiệp vụ",
            "Chương 3  Phân tích yêu cầu",
            "Chương 4  Thiết kế",
            "Chương 5  Thực hiện và triển khai",
            "Chương 6  Thử nghiệm và đánh giá",
            "Chương 7  Kết luận",
            "Tài liệu tham khảo và nguồn bằng chứng",
            "Phụ lục A  Ảnh chụp bằng chứng chạy thử",
        ])

        # Chapter 1
        add_chapter(doc, "Chương 1  Đặt vấn đề")
        heading(doc, "1.1. Bối cảnh", 2)
        add_body(doc, "Các cửa hàng thương mại điện tử thường có danh mục sản phẩm lớn, nhiều loại khách hàng và nhiều điểm tiếp xúc trên website. Khi khách hàng phải tự tìm kiếm giữa nhiều sản phẩm, khả năng khám phá sản phẩm phù hợp phụ thuộc vào khả năng tìm kiếm, dữ liệu hành vi và cách trình bày danh mục. Nhà bán hàng cũng cần biết vị trí gợi ý có tạo lượt nhấp hoặc chuyển đổi hay không.")
        add_body(doc, "RecoPilot được định hướng như một dịch vụ dùng chung cho nhiều merchant. Thay vì mỗi cửa hàng tự xây dựng thuật toán, nền tảng cung cấp API, JavaScript SDK và widget để tích hợp recommendation; dashboard cho phép cấu hình sản phẩm, cửa hàng, widget và experiment. Thiết kế ban đầu xác định rõ yêu cầu đa tenant, tích hợp REST, bảo vệ dữ liệu customer, khả năng mở rộng và bảo trì [1].")
        heading(doc, "1.2. Hiện trạng và vấn đề", 2)
        add_body(doc, "Một hệ thống gợi ý phải xử lý đồng thời nhiều vấn đề nghiệp vụ và kỹ thuật. Merchant cần quản lý catalog và cấu hình. Customer có thể chưa có lịch sử, vì vậy hệ thống phải hỗ trợ cold start. Dữ liệu hành vi cần có consent, được gắn đúng cửa hàng và được bảo vệ khỏi truy cập chéo tenant. Cuối cùng, hiệu quả gợi ý cần được đo qua impression, click và purchase attribution, thay vì chỉ trả danh sách sản phẩm.")
        add_body(doc, "Nếu các chức năng trên được triển khai riêng lẻ, mỗi cửa hàng sẽ phải tự tích hợp API, cache, đo lường và kiểm soát quyền riêng tư. Điều đó làm tăng công sức phát triển và khiến cách tính hiệu quả thiếu nhất quán. Hệ thống được đề xuất để tập trung các chức năng dùng chung, đồng thời giữ phạm vi dữ liệu và quyền truy cập của từng cửa hàng.")
        heading(doc, "1.3. Mục tiêu và phạm vi", 2)
        add_body(doc, "Mục tiêu là xây dựng nguyên mẫu có thể chạy cục bộ, thể hiện các luồng SaaS đa tenant từ quản lý cửa hàng đến cung cấp gợi ý, ghi nhận sự kiện và xem hiệu quả. Phạm vi bao gồm dashboard, storefront demo, REST API, JavaScript SDK/widget, PostgreSQL/SQLite adapter, cache, job handler và pipeline Python đánh giá mô hình.")
        add_body(doc, "Phạm vi không bao gồm xử lý thanh toán thật, kết nối production với sàn thương mại điện tử, triển khai một site Netlify hosted, hay cam kết SLA. Checkout trong storefront chỉ là mô phỏng cục bộ và bị vô hiệu hóa ngoài local. Dữ liệu UCI được dùng cho đánh giá offline về next-basket purchase prediction, không đại diện cho CTR hoặc hành vi xem/giỏ hàng trực tuyến [4, 5].")
        heading(doc, "1.4. Yêu cầu chức năng sơ bộ", 2)
        add_bullets(doc, [
            "Quản lý tài khoản, vai trò, cửa hàng, staff và API key theo phạm vi tenant.",
            "Tạo, cập nhật, tìm kiếm và nhập danh mục sản phẩm cùng danh mục con.",
            "Cấu hình widget và nhận danh sách recommendation phù hợp với cửa hàng, ngữ cảnh và quy tắc catalog.",
            "Thu thập sự kiện product_view, product_click, add_to_cart, purchase, search và recommendation_impression sau consent hợp lệ.",
            "Tính analytics, attribution và kết quả experiment theo widget, biến thể và thời gian.",
            "Cho phép rút consent và xóa dữ liệu customer theo luồng được phân quyền.",
        ])
        doc.add_page_break()
        heading(doc, "1.5. Giải pháp xây dựng", 2)
        add_body(doc, "Backend sử dụng modular monolith có phân lớp để các module nghiệp vụ cùng chạy trong một ứng dụng nhưng giữ trách nhiệm riêng. Dashboard và widget gọi một API dispatcher dùng chung. Recommendation Engine chọn chiến lược, xếp hạng candidate, áp dụng bộ lọc nghiệp vụ và dùng cache có version. PostgreSQL là adapter cho dữ liệu quan hệ; Redis REST dùng cho cache và rate limit. Python pipeline huấn luyện và đánh giá offline, sau đó xuất artifact cho runtime [1, 2].")
        figure(doc, diagrams["packages"], "Hình 1.1. Phân rã chức năng mức cao của RecoPilot", "Sơ đồ sáu nhóm chức năng RecoPilot")

        # Chapter 2
        add_chapter(doc, "Chương 2  Phân tích nghiệp vụ")
        add_body(doc, "Chương này mô tả các vai trò và quy trình nghiệp vụ của nguyên mẫu. Mô hình tổ chức phản ánh các actor đã có trong thiết kế: quản trị nền tảng, merchant owner, staff, customer và hệ thống cửa hàng tích hợp [1, 3].")
        heading(doc, "2.1. Cơ cấu tổ chức", 2)
        add_table(doc, ["Vai trò", "Mục tiêu nghiệp vụ", "Quyền và giới hạn"], [
            ("Platform Admin", "Quản lý tenant và vận hành nền tảng", "Quyền quản trị nền tảng; hoạt động cần được giới hạn và ghi nhận"),
            ("Merchant Owner", "Thiết lập merchant, store, catalog, key, widget và experiment", "Quản lý dữ liệu thuộc tenant của mình; không truy cập tenant khác"),
            ("Merchant Staff", "Theo dõi công việc cửa hàng", "Quyền đọc được cấp; implementation hiện giữ staff ở chế độ read-only"),
            ("Customer / Visitor", "Nhận gợi ý và quyết định có đồng ý theo dõi hay không", "Gửi yêu cầu public theo API key cửa hàng; sự kiện yêu cầu consent"),
            ("E-commerce Platform", "Đồng bộ catalog và gửi sự kiện server-side", "Dùng API key theo store và scope; purchase cần quyền tin cậy phía server"),
        ], [1.25, 2.25, 3.0], font_size=8.4)
        heading(doc, "2.2. Các quy trình nghiệp vụ", 2)
        add_table(doc, ["Quy trình", "Luồng nghiệp vụ", "Kết quả cần đạt"], [
            ("Onboarding", "Merchant tạo tài khoản → tạo store → khai báo domain → tạo public/server key", "Store có tenant scope và thông tin tích hợp"),
            ("Quản lý catalog", "Merchant thêm/sửa sản phẩm hoặc nhập CSV/JSON → hệ thống kiểm tra → upsert theo store", "Catalog hợp lệ; bản ghi không trùng theo khóa tích hợp"),
            ("Nhận recommendation", "Widget gửi store key và context → API xác thực → service đọc cache hoặc tạo/xếp hạng candidate → lọc → trả JSON", "Danh sách chỉ chứa sản phẩm hợp lệ của đúng store"),
            ("Theo dõi sự kiện", "Customer chọn consent → SDK gửi event → API kiểm tra consent, scope, loại event và idempotency", "Sự kiện hợp lệ được lưu; event không consent bị chặn"),
            ("Đo hiệu quả", "Recommendation impression/click và purchase tin cậy → attribution → dashboard/CSV/experiment metrics", "Merchant xem counts, CTR, conversion và revenue theo dữ liệu có attribution"),
            ("Privacy", "Customer rút consent để dừng theo dõi mới; merchant xóa hồ sơ theo chính sách", "Consent false hoặc dữ liệu live liên quan được xóa; rút consent không tự xóa lịch sử"),
            ("Xử lý nền", "Import/aggregate/retention được đưa vào job → worker claim và xử lý → cập nhật trạng thái", "Tác vụ nặng được tách khỏi request tương tác trong phạm vi hỗ trợ"),
        ], [1.15, 3.35, 2.0], font_size=8.1)
        heading(doc, "2.3. Các lớp lĩnh vực", 2)
        add_body(doc, "Mô hình miền khái niệm có 15 thực thể nghiệp vụ chính. Session, job và bảng tổng hợp ngày là các bảng hỗ trợ triển khai, không thay đổi các khái niệm cốt lõi trong mô hình [1, 2].")
        add_table(doc, ["Lớp / thực thể", "Trách nhiệm", "Quan hệ tiêu biểu"], [
            ("Merchant", "Đại diện tenant bán hàng", "Sở hữu nhiều User và Store"),
            ("User", "Tài khoản, mật khẩu băm và trạng thái", "Thuộc Merchant; có vai trò"),
            ("Store", "Cấu hình cửa hàng, domain và status", "Thuộc Merchant; cha của catalog và dữ liệu hành vi"),
            ("StoreApiKey", "Khóa hash, scope, status", "Thuộc Store; public hoặc server"),
            ("Category / Product", "Danh mục và thông tin sản phẩm", "Product thuộc Store và có thể thuộc Category"),
            ("CustomerProfile", "Hồ sơ visitor/customer giả danh và consent", "Thuộc Store; liên kết events và assignments"),
            ("InteractionEvent", "Lưu loại event, thời gian, sản phẩm và metadata giới hạn", "Thuộc profile/store; có tính idempotent"),
            ("Widget", "Cấu hình vị trí và chiến lược gợi ý", "Thuộc Store; liên kết recommendations và experiment"),
            ("Recommendation", "Kết quả recommendation đã trả", "Thuộc store/widget/profile; có thể thuộc experiment"),
            ("Experiment / Assignment", "Trạng thái experiment và phân nhóm ổn định", "Experiment gắn widget; assignment gắn profile/variant"),
            ("Impression / Click", "Theo dõi hiển thị và nhấp", "Click có thể gắn với recommendation/impression"),
            ("OrderAttribution", "Ghi nhận conversion và giá trị đơn hàng", "Chỉ gắn với click hợp lệ và purchase đáng tin cậy"),
        ], [1.35, 2.7, 2.45], font_size=8.2)

        # Chapter 3
        add_chapter(doc, "Chương 3  Phân tích yêu cầu")
        heading(doc, "3.1. Yêu cầu chức năng", 2)
        heading(doc, "3.1.1. Tổng quan về yêu cầu chức năng", 3)
        add_body(doc, "Các chức năng được nhóm theo năng lực nghiệp vụ thay vì theo màn hình. Cấu trúc này giúp API, dashboard, SDK và worker dùng chung quy tắc nghiệp vụ [1, 2].")
        figure(doc, diagrams["packages"], "Hình 3.1. Biểu đồ gói chức năng", "Biểu đồ các gói chức năng RecoPilot")
        add_table(doc, ["Nhóm chức năng", "Chức năng con"], [
            ("Identity và tenancy", "Đăng ký/đăng nhập; role; session; store scope; API key"),
            ("Catalog và integration", "CRUD product/category; tìm kiếm; import; widget; adapter"),
            ("Customer data", "Consent; profile giả danh; event; rút consent; xóa dữ liệu"),
            ("Recommendation", "Strategy; candidate; ranking; business filter; experiment; cache"),
            ("Analytics và experiment", "Impression; click; attribution; CTR; conversion; CSV; variant metrics"),
            ("Operations và ML", "Health; job; retention; Python ETL; train; evaluation; artifact"),
        ], [1.75, 4.75], font_size=8.5)
        heading(doc, "Các nhóm ca sử dụng", 3)
        figure(doc, diagrams["usecases"], "Hình 3.2. Biểu đồ ca sử dụng tổng quát", "Biểu đồ actor và ca sử dụng của RecoPilot")
        add_table(doc, ["Nhóm", "Ca sử dụng", "Actor chính"], [
            ("Tài khoản", "UC001 Quản lý tài khoản và phiên", "Owner, staff, admin"),
            ("Cửa hàng", "UC002 Quản lý store và API key", "Owner"),
            ("Catalog", "UC003 Quản lý sản phẩm và danh mục", "Owner, hệ thống tích hợp"),
            ("Gợi ý", "UC004 Nhận gợi ý", "Customer, SDK/widget"),
            ("Customer data", "UC005 Consent và event; UC008 privacy", "Customer, hệ thống tích hợp, owner theo chính sách"),
            ("Analytics", "UC006 Analytics; UC007 experiment", "Owner, staff được cấp quyền"),
            ("Operations", "UC009 Import và xử lý nền", "Owner, scheduler/worker"),
        ], [1.3, 3.4, 1.8], font_size=8.3)

        heading(doc, "3.1.2. Đặc tả ca sử dụng", 3)
        add_body(doc, "Các mã UC dưới đây được dùng để thống nhất đặc tả trong báo cáo. Điều kiện thành công và nhánh lỗi được viết theo hành vi đã thiết kế; phạm vi đã chạy được ghi riêng trong Chương 6.")
        add_use_case(doc, "UC001", "Quản lý tài khoản và phiên đăng nhập", "Merchant owner, staff hoặc platform admin", "Người dùng chưa có phiên hợp lệ; khi đăng nhập phải có tài khoản đang hoạt động.", "Người dùng gửi thông tin đăng nhập; API kiểm tra đầu vào và thông tin xác thực; mật khẩu được xác minh bằng scrypt; session được lưu và JWT có thời hạn được trả về; các request sau được kiểm tra session, role và tenant scope.", "Email đã tồn tại hoặc dữ liệu sai bị từ chối; mật khẩu/JWT không hợp lệ trả lỗi xác thực; logout thu hồi session để token đó không dùng tiếp được.", "Người dùng nhận phiên hợp lệ và chỉ truy cập chức năng đúng vai trò.")
        add_use_case(doc, "UC002", "Quản lý store và API key", "Merchant owner", "Owner đã đăng nhập và thuộc merchant hợp lệ.", "Owner tạo store và domain; tạo public key hoặc server key; API lưu hash, scope và trạng thái; dashboard hiển thị key theo quy tắc an toàn.", "Store ID không thuộc tenant hoặc người dùng không đủ quyền bị từ chối; key bị revoke/inactive không xác thực được.", "Store và key gắn đúng tenant; public/server scope được dùng để bảo vệ API.")
        add_use_case(doc, "UC003", "Quản lý catalog", "Merchant owner hoặc hệ thống tích hợp được xác thực", "Store đang hoạt động; API principal đã resolve store scope.", "Người dùng thêm/sửa product hoặc category, hay gửi file import; hệ thống validate giá, stock, trạng thái và URL; dữ liệu được upsert theo khóa của store.", "Dữ liệu sai được trả lỗi theo dòng; liên kết sang category/store khác bị từ chối; import lặp lại không tạo bản ghi trùng theo external ID.", "Catalog thuộc đúng store và sẵn sàng cho lọc recommendation.")
        add_use_case(doc, "UC004", "Nhận gợi ý sản phẩm", "Customer thông qua SDK/widget hoặc client tích hợp", "Store và API key hợp lệ; widget tồn tại; request có context hợp lệ.", "API xác thực key và store; áp dụng admission control; service lấy cache theo version; nếu cache miss thì lấy candidate/history phù hợp consent, chọn strategy/variant, tính score, loại sản phẩm không hoạt động/ẩn/hết hàng/sai category/trùng context; lưu recommendation và trả JSON.", "Không có history thì dùng popularity/cold-start; Redis lỗi cho phép fallback theo policy; key sai bị từ chối; hàng đợi đầy/hết thời gian trả 503 kèm Retry-After.", "Client nhận danh sách sản phẩm đã lọc và recommendation ID để tiếp tục tracking.")
        add_use_case(doc, "UC005", "Gửi consent và sự kiện customer", "Customer/visitor và SDK hoặc hệ thống cửa hàng", "API key public thuộc store; profile visitor được giả danh hóa; sự kiện chỉ được lưu sau consent hợp lệ.", "Customer đưa ra lựa chọn consent; SDK gửi lựa chọn; sau đó gửi event đơn/lô; API kiểm tra type, product, metadata, timestamp, consent và idempotency trước khi lưu.", "Thiếu consent hoặc event sai bị từ chối; event lặp được nhận diện; lỗi mạng có thể retry theo cơ chế client; purchase cần server scope/actor đáng tin cậy và kiểm tra attribution.", "Sự kiện hợp lệ được lưu vào đúng tenant; dữ liệu không consent không đi vào lịch sử cá nhân hóa.")
        add_use_case(doc, "UC006", "Xem analytics và xuất dữ liệu", "Merchant owner hoặc staff có quyền đọc", "Người dùng đã xác thực; store nằm trong tenant của người dùng.", "Merchant chọn khoảng thời gian/widget; hệ thống tổng hợp impression, click, attributed conversion và revenue; dashboard hiển thị chỉ số; người dùng có thể tải CSV.", "Request tenant sai bị 403; khoảng lọc sai bị báo lỗi; purchase thiếu click hợp lệ không được tính là attributed revenue.", "Merchant nhận số liệu theo phạm vi store và khoảng thời gian đã chọn.")
        add_use_case(doc, "UC007", "Tạo và theo dõi experiment A/B", "Merchant owner", "Widget tồn tại và owner có quyền cấu hình.", "Owner tạo các variant/strategy và tỷ lệ phân bổ; khi visitor đủ điều kiện yêu cầu gợi ý, hệ thống cấp assignment ổn định; impression/click/conversion được gắn variant; dashboard hiển thị metrics.", "Experiment paused/completed không nhận assignment mới; visitor đã gán giữ variant ổn định; quyền sai bị từ chối.", "Experiment lưu trạng thái, assignment và metrics theo variant. Khoảng tin cậy hiện dùng xấp xỉ impression-level, cần thận trọng khi visitor lặp lại.")
        add_use_case(doc, "UC008", "Rút consent và xóa dữ liệu customer", "Customer rút consent qua SDK; merchant owner xóa hồ sơ theo chính sách", "Profile được xác định trong phạm vi store; owner phải được phân quyền khi xóa.", "SDK gửi consent=false; API cập nhật trạng thái và ngừng theo dõi mới; nếu thực hiện xóa, hệ thống xóa profile, events và các bản ghi liên quan, đồng thời làm mới version/aggregate phù hợp.", "Lỗi tạm thời khi rút consent giữ visitor ID để retry; rút consent không xóa event lịch sử; thao tác xóa tenant khác bị từ chối.", "Consent phản ánh lựa chọn mới hoặc dữ liệu live bị xóa theo yêu cầu. Artifact nghiên cứu lịch sử không tự dựng lại sau xóa.")
        add_use_case(doc, "UC009", "Nhập dữ liệu và xử lý nền", "Merchant owner, scheduler hoặc worker", "Job được tạo với payload hợp lệ; worker có secret và database.", "Worker claim job theo batch; PostgreSQL dùng SKIP LOCKED, claim gắn lease; handler nhập/aggregate theo cách idempotent; worker heartbeat và đánh dấu completed.", "Job lỗi hoặc lease hết hạn có thể retry tối đa ba lần; quá ngưỡng chuyển failed; job do worker khác giữ lease không được claim trùng.", "Trạng thái job được cập nhật; tác vụ có thể quan sát và retry trong giới hạn cấu hình.")

        heading(doc, "3.2. Yêu cầu phi chức năng", 2)
        add_table(doc, ["Mã", "Yêu cầu", "Cách đánh giá và trạng thái"], [
            ("NFR-01", "Hiệu năng: p95 API recommendation dưới 500 ms trong điều kiện tải và cấu hình được xác định.", "Đây là mục tiêu thiết kế; chỉ đạt ở mức 100 request trong sweep 3–8 replica, không đạt từ 1.000 request đồng thời."),
            ("NFR-02", "Bảo mật: xác thực người dùng/API key; kiểm tra role, scope và tenant ở mọi request.", "Cross-tenant owner/key probes trả 403; chưa có RLS trong PostgreSQL."),
            ("NFR-03", "Privacy: chỉ lưu event sau consent; hỗ trợ rút consent và xóa dữ liệu live.", "Các flow cục bộ đã được kiểm tra; artifact nghiên cứu cố định không tự bị xóa/retrain."),
            ("NFR-04", "Khả năng mở rộng: API stateless có thể nhân bản; database/cache dùng chung.", "3–8 local replicas chạy được với pool tổng 50; chưa đo Netlify hosted."),
            ("NFR-05", "Tính toàn vẹn: tenant-safe relationships, unique/idempotent writes và transaction nơi cần.", "SQLite/PostgreSQL integrity và representative FK checks đạt; production restore chưa diễn tập."),
            ("NFR-06", "Khả năng chịu lỗi: cache/rate adapter có hành vi khi Redis lỗi; job có retry.", "Redis outage fallback đạt cục bộ; rate fallback không phân tán; worker lease được kiểm tra cục bộ."),
            ("NFR-07", "Tương thích: REST API, JavaScript SDK/widget và catalog adapters.", "REST/SDK flows và fixture adapters được test; connector marketplace trực tiếp chưa có."),
            ("NFR-08", "Khả năng bảo trì: module hóa, dependency direction rõ và repository boundary.", "Modular monolith có phân lớp; boundary chưa hoàn chỉnh vì API/service còn SQL trực tiếp."),
            ("NFR-09", "Vận hành: health check, request IDs/logs, migration và kiểm tra tích hợp.", "Health, migrations, local build được chạy; hosted dashboards, alerts, backup/restore chưa kiểm tra."),
            ("NFR-10", "Usability và accessibility: các trạng thái loading/error và responsive cần rõ ràng.", "Luồng desktop được kiểm tra; mobile và accessibility audit chưa hoàn thành."),
        ], [0.7, 3.05, 2.75], font_size=8.0)

        # Chapter 4
        add_chapter(doc, "Chương 4  Thiết kế")
        heading(doc, "4.1. Kiến trúc", 2)
        heading(doc, "4.1.1. Kiến trúc logic", 3)
        add_body(doc, "Kiến trúc dùng modular monolith ở backend. Các tầng logic gồm presentation, API, business services, data access và infrastructure. Frontend/SDK gọi API dispatcher dùng chung; API xác thực principal và điều phối service; service dùng repository/adapters để truy cập database/cache. Python pipeline chạy ngoại tuyến và phát artifact cho recommendation runtime [1, 2].")
        figure(doc, diagrams["layers"], "Hình 4.1. Kiến trúc logic phân lớp của RecoPilot", "Sơ đồ năm tầng kiến trúc logic")
        add_body(doc, "Phân lớp làm rõ trách nhiệm nhưng chưa được tuân thủ hoàn toàn ở mức mã nguồn: API và một số service vẫn truy vấn SQL trực tiếp. Đây là điểm lệch kiến trúc được ghi trong audit; việc tách toàn bộ truy cập dữ liệu chưa hoàn tất [5].")
        heading(doc, "4.1.2. Kiến trúc triển khai", 3)
        add_body(doc, "Mục tiêu triển khai gồm frontend tĩnh trên Netlify, API trên Netlify Functions, PostgreSQL tương thích, Redis REST, scheduled/background handlers và pipeline Python chạy offline. Trong phát triển, ứng dụng có thể dùng SQLite và cache in-memory. Docker PostgreSQL 16 và Redis 7 qua REST proxy đã được dùng để kiểm tra adapter; Netlify CLI offline đã đóng gói và chạy function local. Không có site Netlify liên kết nên các node hosted trong sơ đồ là thiết kế mục tiêu, chưa phải hạ tầng đã triển khai [2, 5, 8].")
        figure(doc, diagrams["deployment"], "Hình 4.2. Mô hình triển khai mục tiêu và môi trường kiểm thử", "Sơ đồ Netlify, PostgreSQL, Redis, Python và Docker QA")
        add_table(doc, ["Thành phần", "Vai trò", "Trạng thái kiểm chứng"], [
            ("Netlify static site", "Phục vụ dashboard/storefront", "Netlify CLI local đạt browser checks; hosted deployment chưa chạy"),
            ("Netlify Functions", "API routes dùng dispatcher chung", "Offline build đóng gói api, maintenance, queue, worker-background"),
            ("PostgreSQL", "Dữ liệu tenant, catalog, events, recommendations", "PostgreSQL 16.16 Docker migrations/API/load checks đạt"),
            ("Redis REST", "Cache và rate-limit dùng chung giữa replicas", "Redis 7 REST proxy local đạt; managed Redis chưa kiểm chứng"),
            ("Python pipeline", "ETL, train, evaluate và xuất artifact offline", "Full UCI evaluation chạy; không có candidate mới được promote"),
            ("Background handlers", "Queue, retention, maintenance và batch work", "Handler tồn tại; hosted schedule execution chưa kiểm tra"),
        ], [1.4, 2.6, 2.5], font_size=8.2)
        heading(doc, "4.2. Các kỹ thuật thiết kế", 2)
        add_table(doc, ["Kỹ thuật", "Áp dụng", "Đánh giá"], [
            ("Layered architecture / modular monolith", "Tách presentation, API, service, repository/adapters và infrastructure trong một backend.", "Giảm vận hành so với microservices lúc đầu; boundary SQL còn chưa đầy đủ."),
            ("Boundary–Control–Entity và REST dispatcher", "Boundary nhận input ở dashboard/API; controller điều phối; service xử lý nghiệp vụ và entity/repository quản lý dữ liệu.", "Làm rõ vai trò UI/webservice; test độc lập còn cần mở rộng cho từng boundary."),
            ("Repository Pattern", "Product, store, event, customer và experiment repositories; store scope truyền vào truy vấn.", "Tăng khả năng kiểm thử và giới hạn tenant; cần di chuyển SQL còn nằm trong API/service."),
            ("Strategy Pattern", "Popularity, content-based, collaborative và hybrid ranking strategies.", "Cho phép thay đổi chiến lược theo widget/experiment mà không đổi dispatcher."),
            ("Factory Pattern", "Chọn strategy theo widget/experiment configuration.", "Tập trung khởi tạo strategy; cấu hình không hợp lệ cần có nhánh fallback được kiểm thử."),
            ("Adapter Pattern", "PostgreSQL/SQLite, memory/Redis REST và catalog import adapters.", "Cho phép runtime khác nhau; marketplace adapters hiện là fixture mappings chứ chưa kết nối live."),
            ("Cache-aside và versioned key", "Recommendation service đọc cache, tính khi miss và ghi kết quả gắn store/widget version.", "Lần gọi lặp lại có cache hit; thay đổi catalog/widget làm đổi version key."),
            ("Admission control và bounded queue", "Giới hạn request in-flight và số waiter trước body/auth/database work.", "Hạn chế dồn tải vào pool; giới hạn là per-process nên cần tính tổng khi scale ngang."),
            ("Leased background job", "Claim batch với SKIP LOCKED, lease, heartbeat, retry và giới hạn attempts.", "PostgreSQL tests xác nhận claim độc quyền và reclaim; handler side effects vẫn cần idempotent."),
        ], [1.55, 2.75, 2.2], font_size=8.1)
        heading(doc, "4.3. Thiết kế ca sử dụng", 2)
        heading(doc, "UC001  Đăng nhập và kiểm tra quyền", 3)
        add_table(doc, ["Lớp", "Vai trò trong cấu trúc"], [
            ("Login Boundary / API", "Nhận email/password và trả token hoặc lỗi chuẩn hóa."),
            ("AccountService / Auth Middleware", "Xác minh password, tạo/thu hồi session, xác thực JWT/API key, role và tenant."),
            ("User / Merchant / Session", "Các thực thể lưu danh tính, quan hệ tenant và session hiện hành."),
            ("AccountRepository / Database Adapter", "Đọc và ghi account/session trong phạm vi cần thiết."),
        ], [2.0, 4.5], font_size=8.4)
        add_table(doc, ["Bước", "Tương tác"], [
            ("1", "Browser → API: POST /auth/login với thông tin xác thực."),
            ("2", "API → AccountService: validate input, áp dụng rate limit và kiểm tra tài khoản."),
            ("3", "AccountService → Repository: đọc password hash/status và tạo session hợp lệ."),
            ("4", "API → Browser: trả JWT có hạn; các request sau phải resolve role và store scope."),
            ("5", "Logout: xóa session; token đã thu hồi không tiếp tục được dùng."),
        ], [0.72, 5.78], font_size=8.4)
        heading(doc, "UC004  Nhận gợi ý sản phẩm", 3)
        add_body(doc, "Cấu trúc đối tượng gồm Recommendation API/Controller ở boundary, RecommendationService điều phối nghiệp vụ, RankingService tính điểm, strategy factory chọn phương pháp, cùng ProductRepository, Event/CustomerRepository, RecommendationRepository và Cache adapter. Các đối tượng dùng store scope được xác thực, không tin store ID tự do từ client [2].")
        figure(doc, diagrams["sequence"], "Hình 4.3. Biểu đồ trình tự xử lý recommendation", "Sequence diagram từ widget qua API, service, cache và PostgreSQL")
        add_table(doc, ["Bước", "Xử lý thiết kế"], [
            ("1", "Widget gửi widget ID, context và visitor reference qua public key."),
            ("2", "Auth middleware xác thực key, store, trạng thái và request scope."),
            ("3", "Admission gate giới hạn active request và waiter trước truy vấn nặng."),
            ("4", "Recommendation service kiểm tra cache theo tenant, widget version, catalog version và context."),
            ("5", "Cache miss: lấy catalog/event summary, chọn strategy và variant, tính điểm, lọc trạng thái/stock/category/current item."),
            ("6", "Lưu recommendation record; trả products, strategy, experiment variant và ID cho client."),
        ], [0.72, 5.78], font_size=8.3)
        doc.add_page_break()
        heading(doc, "UC005  Consent và tracking", 3)
        add_table(doc, ["Lớp", "Vai trò"], [
            ("SDK / Event Boundary", "Gửi lựa chọn consent và event; không lưu server secret trong trình duyệt."),
            ("EventService", "Kiểm tra event type, product, consent, metadata, deduplication và purchase trust."),
            ("CustomerProfile / InteractionEvent", "Lưu consent state và lịch sử event giả danh hóa."),
            ("CustomerRepository / EventRepository", "Đọc/ghi trong store scope; xóa liên quan khi có yêu cầu xóa."),
        ], [2.1, 4.4], font_size=8.4)
        add_table(doc, ["Bước", "Tương tác"], [
            ("1", "Customer chọn consent; SDK gửi lựa chọn qua public key của store."),
            ("2", "API xác thực key/store và ghi consent vào profile giả danh hóa."),
            ("3", "SDK gửi view/click/cart/search/impression; EventService từ chối khi thiếu consent."),
            ("4", "Purchase yêu cầu server key/session đáng tin cậy; attribution cần click hợp lệ."),
            ("5", "Rút consent dừng tracking mới; xóa hồ sơ là thao tác riêng và xóa cascade dữ liệu live."),
        ], [0.72, 5.78], font_size=8.4)

        # Chapter 5
        add_chapter(doc, "Chương 5  Thực hiện và triển khai")
        heading(doc, "5.1. Cấu trúc mã nguồn và thành phần triển khai", 2)
        add_body(doc, "Repository tổ chức mã theo module và adapter để giữ backend ở dạng modular monolith. Frontend tĩnh và JavaScript SDK là các client riêng; pipeline Python tách khỏi request runtime. Netlify wrappers gọi dispatcher chung để logic API không bị nhân đôi [2].")
        add_table(doc, ["Thư mục / file", "Thành phần", "Trách nhiệm"], [
            ("frontend/", "Dashboard và storefront tĩnh", "Giao diện merchant/customer và tích hợp SDK/widget."),
            ("sdk/", "JavaScript SDK/widget", "Consent, event queue, request recommendation, impression/click."),
            ("src/api.mjs", "API dispatcher", "Route, auth boundary, validation và gọi business services."),
            ("src/domain/ và src/middleware/", "Domain primitives và middleware", "ID/time/hash/JWT helpers, authentication, authorization, store scope."),
            ("src/services/", "Business services", "Account, catalog, events/privacy, recommendation, analytics, experiments, jobs."),
            ("src/repositories/", "Scoped repositories", "Truy cập dữ liệu theo tenant; boundary hiện chưa bao phủ mọi SQL."),
            ("src/adapters/ và src/infrastructure/", "Adapter và hạ tầng", "Catalog import, database, cache, pool, runtime config."),
            ("netlify/functions/", "Function entrypoints", "API, maintenance, queue và background worker wrapper."),
            ("python_engine/", "Offline ML pipeline", "ETL, ranking strategy, evaluation và artifact."),
            ("migrations/ và scripts/", "Schema và vận hành", "Migration, seed, server và maintenance utilities."),
            ("tests/ và reports/", "Kiểm thử và bằng chứng", "Node/Python/browser tests, load results, logs, traces và reports."),
        ], [1.75, 1.65, 3.1], font_size=8.1)
        heading(doc, "5.2. Môi trường triển khai", 2)
        heading(doc, "5.2.1. Phát triển cục bộ", 3)
        add_body(doc, "Môi trường local dùng Node.js 22.13 trở lên để có node:sqlite và Python 3.10 trở lên cho pipeline dữ liệu. SQLite và in-memory cache phù hợp cho phát triển đơn tiến trình; dữ liệu full UCI được tách trong database demo riêng. Cấu hình demo checkout chỉ dùng local và không thực hiện thanh toán.")
        heading(doc, "5.2.2. Tích hợp PostgreSQL và Redis", 3)
        add_body(doc, "Môi trường QA sử dụng PostgreSQL 16.16 và Redis 7 trong Docker. Redis REST proxy mô phỏng giao diện REST cho kiểm tra adapter. Mỗi load profile dùng database riêng, chạy migration/seed, khởi tạo API replicas trên chung network, lấy metric và xóa database sau khi kết thúc. Pool tổng được giới hạn để không nhầm tăng replica với tăng kết nối cơ sở dữ liệu [7].")
        doc.add_page_break()
        heading(doc, "5.2.3. Netlify", 3)
        add_body(doc, "Cấu hình offline build đóng gói bốn entrypoint api.mjs, maintenance.mjs, queue.mjs và worker-background.mjs. Netlify CLI offline chạy dashboard và function redirect trên Docker PostgreSQL/Redis, đạt 9/9 browser checks. Workspace không có Netlify site ID liên kết nên chưa có hosted preview/deploy; các giới hạn managed database/cache, function concurrency, scheduled execution, vùng triển khai và hosted capacity vẫn chưa được xác nhận [8].")
        add_table(doc, ["Lệnh / bước", "Mục đích", "Ghi chú triển khai"], [
            ("npm test", "Node API/service/SDK regression", "Lần chạy mới nhất ghi nhận 31/31 test pass."),
            ("pytest -q", "Python pipeline/ML regression", "Bằng chứng cuối được lưu: 23/23 test pass."),
            ("netlify build --offline", "Đóng gói function cục bộ", "Thành công; không tương đương deploy hosted."),
            ("Docker QA compose", "PostgreSQL + Redis REST integration", "Dùng secrets local test; không sử dụng trong môi trường public."),
            ("Netlify dev --offline", "Kiểm tra redirect và function handler", "9/9 checks pass; chưa xác nhận site hosted."),
        ], [1.65, 2.1, 2.75], font_size=8.2)

        # Chapter 6
        add_chapter(doc, "Chương 6  Thử nghiệm và đánh giá")
        add_body(doc, "Chương này sử dụng hai kịch bản có thể lặp lại từ artifact: kiểm tra chức năng và mô hình; kiểm tra tải theo số API replicas. Kết quả gắn với cấu hình cụ thể và không được suy rộng thành SLA production [5–8].")
        heading(doc, "6.1. Các kịch bản thử nghiệm", 2)
        heading(doc, "Kịch bản 1  Kiểm tra chức năng và mô hình", 3)
        add_body(doc, "Kịch bản chức năng tạo merchant/store, quản lý catalog, cấu hình widget/experiment, gửi recommendation, xem analytics và thực hiện consent/privacy. Các trường hợp an toàn gồm role, public/server key, cross-tenant request, sản phẩm hidden/out-of-stock/current-product, cache hit/invalidation, purchase attribution và customer deletion.")
        add_table(doc, ["Nhóm kiểm thử", "Điều kiện/luồng", "Kết quả thực tế"], [
            ("Auth/tenant", "Đăng nhập, session, owner/staff/admin, tenant scope", "Các đường đi được test; ba probe cross-tenant đại diện trả 403."),
            ("Catalog/gợi ý", "CRUD, search, category, hidden, stock, current item, strategy, variant", "Luồng kiểm tra đạt; recommendation API trả 200; cache hit và version refresh quan sát được."),
            ("Consent", "Không consent, consent, withdrawal có lỗi retry, deletion", "Event không consent bị chặn; retry giữ visitor identity; xóa cascade dữ liệu live."),
            ("Analytics/A-B", "Impression/click/purchase attribution, export, assignment", "Dashboard/CSV nhận attribution; variant ổn định trong repeat request."),
            ("Browser/Netlify", "Dashboard, analytics/experiment routes, recs, consent, checkout guard", "Independent browser audit 20/20; Netlify CLI offline 9/9; không có lỗi browser bất ngờ."),
            ("Regression suites", "Node API/service/SDK và Python pipeline/ML", "31/31 Node test và 23/23 Python test pass trong các lần chạy được ghi nhận."),
        ], [1.2, 2.6, 2.7], font_size=8.0)
        add_body(doc, "Phần mô hình dùng full UCI Online Retail đã làm sạch. Split theo thời gian bảo toàn biên đơn hàng/timestamp; model selection chỉ dựa trên development/validation. Test cuối gồm giai đoạn 11/11/2011 12:20 đến 09/12/2011 12:50, có 2.501 đơn hàng và 1.553 khách hàng. Giai đoạn này đã dùng cho đánh giá baseline nên không chạy lại như xác nhận mới [4].")
        heading(doc, "Kịch bản 2  Kiểm thử tải theo 3–8 API replica", 3)
        add_body(doc, "Môi trường gồm Node 22 API containers, PostgreSQL 16, Redis 7 REST proxy và load generator trên cùng Docker network. Sáu profile 3, 4, 5, 6, 7, 8 replicas dùng pool/admission tổng 50 và waiter budget tổng 5.000. Mỗi profile chạy burst 100/1.000/5.000 request đồng thời; 601-request rate-limit cross-replica; ramp 100→500 req/s trong 20 giây; soak 500 req/s trong 60 giây. Docker stats được lấy mẫu xấp xỉ mỗi giây [7].")
        add_body(doc, "Định nghĩa kết quả: burst/soak pass khi đủ số request nhận HTTP 200 và không có transport error; rate-limit pass khi 600 yêu cầu được phép và yêu cầu vượt giới hạn nhận 429; p95 được báo cáo độc lập với tỷ lệ thành công. Không đặt ngưỡng NDCG tùy ý; đánh giá model theo baseline được xác định trước.")

        doc.add_page_break()
        heading(doc, "6.2. Đánh giá", 2)
        heading(doc, "6.2.1. Chất lượng recommendation offline", 3)
        add_table(doc, ["Metric / kiểm tra", "Kết quả", "Diễn giải"], [
            ("Dữ liệu", "541.909 raw rows; 389.567 clean rows", "Làm sạch xử lý invalid, duplicate và ambiguous-order rows."),
            ("Selection", "repeat; development NDCG@10 = 0,2451", "Không ứng viên nào vượt baseline trong bước selection."),
            ("Reserved test", "2.501 orders; 1.553 users", "Đã tiêu thụ; không xem là xác nhận độc lập mới."),
            ("NDCG@10", "0,257594; delta = 0,000000", "Mô hình được chọn bằng baseline repeat; không có uplift so với baseline."),
            ("Precision@10 / Recall@10", "0,1984 / 0,1726", "Các metric mô tả thứ hạng trong next-basket purchase prediction."),
            ("Hit@10 / Coverage@10", "0,7133 / 0,4259", "Có hit trong top-10 ở 71,33% order; top-10 phủ 42,59% catalog theo metric báo cáo."),
            ("Offline ranking time", "p95 = 0,646 ms", "Python scoring time; không phải HTTP latency."),
        ], [1.65, 1.8, 3.05], font_size=8.2)
        add_body(doc, "Phân tích segment cho thấy NDCG@10 warm users là 0,2766, cold users là 0,1136. Recall của sản phẩm lặp lại là 0,5249, còn sản phẩm mới là 0,0081. Đây là gợi ý rõ về cold-start và khả năng khám phá sản phẩm mới; tuy nhiên segment được tính trên cùng test period đã dùng, vì vậy chỉ mang tính chẩn đoán. Dữ liệu mua hàng không cho phép kết luận về CTR, view/cart/search context hay doanh thu tăng thêm.")
        doc.add_page_break()
        heading(doc, "6.2.2. Hiệu năng và khả năng mở rộng", 3)
        caption(doc, "Bảng 6.2. Kết quả burst và soak theo số lượng API replicas")
        add_body(doc, "Mỗi profile giữ tổng pool/admission slots ở 50. Dãy p95 trong bảng theo thứ tự concurrency 100 / 1.000 / 5.000 request; tốc độ được ghi bằng request/giây.")
        add_table(doc, ["Replica / pool", "p95 100 / 1k / 5k (ms)", "Throughput @5k (req/s)", "HTTP 200 @5k", "Soak 500 req/s, 60s (p95 ms)"], [
            ("3 / 17-17-16", "370 / 1.320 / 4.064", "1.071", "100%", "30k/30k; 7,35"),
            ("4 / 13-13-12-12", "236 / 858 / 2.961", "1.439", "100%", "30k/30k; 6,22"),
            ("5 / 10 mỗi node", "172 / 784 / 3.042", "1.400", "100%", "30k/30k; 9,87"),
            ("6 / 9-9-8-8-8-8", "188 / 787 / 2.761", "1.528", "100%", "30k/30k; 8,91"),
            ("7 / 8-7-7-7-7-7-7", "172 / 783 / 3.039", "1.425", "100%", "30k/30k; 8,57"),
            ("8 / 7-7-6-6-6-6-6-6", "158 / 762 / 2.844", "1.492", "100%", "30k/30k; 8,87"),
        ], [1.35, 1.55, 1.15, 0.85, 1.6], font_size=7.8)
        add_body(doc, "Ở mức 5.000 request, cấu hình 6 replicas đạt p95 thấp nhất và throughput cao nhất trong một lần chạy; 8 replicas cho p95 tốt nhất ở 100 và 1.000 request. Xu hướng không tuyến tính. Khi số replica tăng nhưng tổng pool PostgreSQL không đổi, mỗi replica có ít kết nối hơn; chi phí xác thực, cache và ghi recommendation vẫn dùng chung database/cache.")
        add_body(doc, "Theo mục tiêu thiết kế p95 dưới 500 ms, các cấu hình 3–8 đạt ở mức 100 concurrent request nhưng không đạt ở mức 1.000 và 5.000. Tuy vậy, tại tải rate-controlled 500 req/s, tất cả hoàn thành 30.000/30.000 HTTP 200. Kết quả soak chứng minh khả năng đáp ứng tải mục tiêu đã chọn trong 60 giây, không xác định giới hạn tối đa vì tốc độ chưa được tăng đến điểm bão hòa.")
        heading(doc, "6.2.3. Tài nguyên, kiến trúc và hạn chế", 3)
        add_table(doc, ["Tài nguyên", "Đỉnh lấy mẫu", "Ý nghĩa và giới hạn"], [
            ("API containers ở 8 replicas", "664 MiB RAM cộng gộp", "Dùng được trên laptop; giá trị là tổng peak đồng thời được lấy mẫu, không phải RSS limit."),
            ("Redis REST proxy", "406,78% CPU; 94,52 MiB", "Mức CPU cao hơn Redis server; có thể chỉ ra REST proxy là điểm cần profile sâu hơn."),
            ("PostgreSQL", "218,41% CPU; 235 MiB", "Có hoạt động đáng kể; chưa có đủ evidence để kết luận đây là bottleneck duy nhất."),
            ("Redis server", "Tối đa khoảng 22% CPU; 6,5 MiB", "Server Redis ít bận hơn proxy trong lần sweep này."),
            ("Laptop", "20 logical CPU; 16,1 GiB RAM", "Còn khoảng 1,7 GiB RAM trống ở spot check thấp nhất khi benchmark chạy; không lưu time series host memory."),
        ], [1.35, 1.65, 3.5], font_size=8.1)
        add_body(doc, "Tỷ lệ CPU Docker có thể lớn hơn 100% do sử dụng nhiều lõi. Các resource samples lấy cách nhau khoảng một giây, nên có thể bỏ lỡ peak ngắn và không nên dùng để so sánh chính xác CPU giữa từng profile. Việc Redis REST proxy và PostgreSQL cùng tăng CPU ở một số run gợi ý các dịch vụ chung có thể giới hạn lợi ích khi thêm API replica, nhưng cần tracing/profiling đồng bộ để xác nhận nguyên nhân.")
        doc.add_page_break()
        heading(doc, "6.2.4. Tổng hợp trạng thái nghiệm thu", 3)
        add_table(doc, ["Tiêu chí", "Trạng thái", "Bằng chứng và diễn giải"], [
            ("Luồng chức năng local, API, SDK và browser", "PASS", "31/31 Node, 23/23 Python, 20/20 browser; Netlify CLI offline 9/9 [5, 8, 10]."),
            ("Tenant scope và API key", "PASS", "Ba probe cross-tenant đại diện bị từ chối 403; role/store scope và key scope được kiểm tra [5, 9]."),
            ("Consent, attribution và privacy deletion", "PASS", "Event không consent bị chặn; attribution và xóa dữ liệu live được kiểm tra trong fixture local [5]."),
            ("PostgreSQL/Redis integration, catalog filter và cache", "PASS", "Docker integration; hidden/out-of-stock/current-item filtering, cache hit và version refresh được quan sát [5, 7]."),
            ("Đánh giá mô hình không leakage thời gian", "PASS", "Temporal split và reserved test được dùng; mô hình repeat hòa baseline, delta NDCG@10 = 0 [4]."),
            ("p95 API < 500 ms", "FAIL", "Đạt ở concurrency 100; không đạt ở 1.000 và 5.000 request cho mọi profile 3–8 replica [7]."),
            ("3–8 replicas, burst và soak 500 req/s", "PASS", "Sáu cấu hình hoàn tất workload đã định nghĩa với 100% HTTP 200; chỉ xác nhận trên laptop [7]."),
            ("Netlify hosted deployment và capacity", "BLOCKED", "Không có linked site/staging credentials; chỉ chạy CLI offline, không suy rộng thành hosted behavior [8]."),
            ("Maximum sustainable capacity", "BLOCKED", "Chưa tăng tải đến điểm bão hòa; 500 req/s là soak mục tiêu đã chọn, không phải giới hạn tối đa [7]."),
            ("PostgreSQL RLS", "NOT_APPLICABLE", "Không được chỉ rõ như yêu cầu thiết kế; hiện bảo vệ bằng tenant-scoped authorization/query, chưa có DB-level RLS [2, 9]."),
        ], [1.8, 1.6, 3.1], font_size=7.8)
        add_body(doc, "Verdict: chấp nhận có điều kiện cho nguyên mẫu local và workload được mô tả. Không chấp nhận triển khai production cho đến khi xử lý p95 ở tải cao, hoàn thiện persistence boundary và kiểm chứng trên môi trường hosted. Các trạng thái phản ánh bằng chứng có trong repository, không thay thế đánh giá bảo mật hoặc SLA production [5, 7–9].")

        # Chapter 7
        add_chapter(doc, "Chương 7  Kết luận")
        add_body(doc, "Đánh giá tổng hợp từ Chương 6 cho thấy nguyên mẫu chạy được các luồng SaaS chính và workload local đã định nghĩa; kết quả chưa chứng minh production readiness. Kết luận dưới đây tách kết quả đạt được, hạn chế và công việc cần làm trước khi triển khai thực tế.")
        heading(doc, "7.1. Kết quả đạt được", 2)
        add_body(doc, "Bài tập lớn đã xây dựng và kiểm tra một nguyên mẫu SaaS recommendation đa tenant với dashboard, REST API, JavaScript SDK/widget, catalog, consent/event tracking, recommendation strategies, analytics, A/B experiment và privacy deletion. Kiến trúc modular monolith giúp triển khai các module trong cùng ứng dụng và dùng chung dispatcher giữa local server với Netlify function wrappers.")
        add_body(doc, "Các luồng được kiểm tra cho thấy authentication, store scope, recommendation filtering, cache behavior, consent, attribution và deletion hoạt động trong các trường hợp đã chạy. PostgreSQL và Redis REST adapter đã được kiểm tra bằng Docker. Sáu cấu hình 3–8 API replicas khởi động được trên laptop và hoàn tất workload burst/ramp/soak đã định nghĩa.")
        heading(doc, "7.2. Hạn chế", 2)
        add_bullets(doc, [
            "Chưa có kết quả p95 dưới 500 ms từ mức 1.000 request đồng thời trong sweep replica; burst 5.000 vẫn có p95 từ 2,76 đến 4,06 giây.",
            "Mô hình repeat không vượt repeat baseline trên reserved test; giai đoạn test đã tiêu thụ và không thể dùng lại như xác nhận mới.",
            "Dữ liệu purchase-only không đo được chất lượng theo click/view/cart/search, CTR live hoặc uplift doanh thu; không có snapshot inventory theo thời gian.",
            "Netlify hosted, managed PostgreSQL/Redis, function schedules, region limits và production load chưa được xác nhận.",
            "PostgreSQL RLS chưa có; một số API/service truy vấn SQL trực tiếp; rate-limit fallback khi Redis lỗi chỉ có hiệu lực trên từng process.",
            "Backup/restore drill, MFA, penetration test, accessibility/mobile audit và production monitoring chưa hoàn tất.",
        ])
        heading(doc, "7.3. Hướng phát triển", 2)
        add_numbered(doc, [
            "Tách hoàn toàn SQL khỏi API/service vào repositories có store scope bắt buộc; bổ sung rule kiểm tra dependency direction và cân nhắc RLS cho PostgreSQL.",
            "Profile Redis REST proxy và PostgreSQL bằng distributed tracing, event-loop metrics và query-level explain; kiểm tra trực tiếp Redis protocol/client nếu kiến trúc cho phép thay adapter.",
            "Chạy soak/ramp tăng dần đến khi bắt đầu xuất hiện 429/503 hoặc lỗi, đồng thời giữ cùng pool budget và thực hiện lặp nhiều lần để có độ biến thiên; kiểm tra hosted staging trước khi kết luận capacity production.",
            "Định nghĩa một giai đoạn thời gian mới chưa từng dùng để xác nhận mô hình; báo cáo kết quả warm/cold, repeat/novel và candidate coverage riêng, không rerun reserved test đã tiêu thụ.",
            "Đánh giá recommendation theo event consented mới, từng widget và cohort; đo CTR/conversion trong A/B test với phân tích thống kê phù hợp repeated visitors.",
            "Hoàn thiện chính sách retention và xóa artifact dẫn xuất, test mobile/accessibility, backup/restore, secret rotation, MFA và cảnh báo vận hành.",
        ])
        add_body(doc, "Kết luận cuối cùng: RecoPilot đạt mục tiêu minh họa và kiểm tra các luồng SaaS recommendation trên môi trường cục bộ, đồng thời cho thấy khả năng chạy 3–8 API replicas trên laptop với workload đã định nghĩa. Trước khi triển khai production, cần xử lý mục tiêu độ trễ, kiểm soát dữ liệu ở tầng database, hoàn thiện persistence boundary và kiểm chứng trên môi trường hosted.")

        # References
        add_chapter(doc, "Tài liệu tham khảo và nguồn bằng chứng")
        refs = [
            "[1] RecoPilot. Báo cáo thiết kế hệ thống gốc, docs/SYSTEM_DESIGN_ORIGINAL.txt. Mục tiêu, phạm vi, kiến trúc, module, yêu cầu phi chức năng và mô hình triển khai.",
            "[2] RecoPilot. Architecture and implementation notes, docs/ARCHITECTURE.md. Kiến trúc hiện thực, luồng recommendation/event/authentication và giới hạn boundary.",
            "[3] RecoPilot. Requirements traceability, docs/REQUIREMENTS_TRACEABILITY.md. Yêu cầu, trạng thái kiểm chứng và công việc còn lại.",
            "[4] RecoPilot. Offline recommendation evaluation, reports/ML_REPORT.md; raw metrics: reports/ml_metrics.json. Nguồn dữ liệu: Chen, D. (2015), Online Retail, UCI Machine Learning Repository, DOI 10.24432/C5BW33, CC BY 4.0.",
            "[5] RecoPilot. Independent acceptance report, reports/independent_acceptance/ACCEPTANCE_REPORT.md. Kết quả browser/security/integration, kiến trúc và hiệu năng.",
            "[6] RecoPilot. Local HTTP performance report, reports/PERFORMANCE_REPORT.md. SQLite full-data benchmark và p95 theo concurrency.",
            "[7] RecoPilot. Local 3–8 API replica capacity test, reports/independent_acceptance/LOCAL_3_TO_8_API_REPLICA_CAPACITY.md, cùng JSON kết quả và Docker resource samples.",
            "[8] RecoPilot. Netlify local runtime results, reports/independent_acceptance/netlify_local_results.json, netlify_local_trace.zip và ảnh chụp màn hình liên quan.",
            "[9] RecoPilot. Security and privacy review, docs/SECURITY.md. Controls đã kiểm chứng và gap triển khai.",
            "[10] RecoPilot. Test plan and coverage limits, docs/TEST_PLAN.md. Các lệnh chạy, browser scenarios và giới hạn môi trường.",
            "[11] RecoPilot. Playwright browser traces, reports/independent_acceptance/trace.zip và netlify_local_trace.zip. Trace gồm action, network và screencast cho các workflow đã chạy.",
        ]
        for item in refs:
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.28)
            p.paragraph_format.first_line_indent = Inches(-0.28)
            p.paragraph_format.space_after = Pt(7)
            p.paragraph_format.line_spacing = 1.1
            r = p.add_run(item)
            set_run_font(r, size=9.5)

        # Evidence appendix: cropped viewport strips retain the original repository screenshots.
        add_chapter(doc, "Phụ lục A  Ảnh chụp bằng chứng chạy thử")
        add_body(doc, "Các ảnh dưới đây là crop từ screenshot lưu trong repository, dùng để đọc trạng thái quan trọng mà không thay đổi ảnh gốc. Trace Playwright có thể mở bằng Playwright Trace Viewer từ reports/independent_acceptance/trace.zip và netlify_local_trace.zip; log, JSON kết quả và acceptance report được liệt kê ở [5], [7], [8], [11].")
        evidence = [
            ("postgres_redis_checkout.png", (180, 0, 1260, 330), "Hình A.1. Storefront trên Docker: consent UI và checkout mô phỏng được ghi nhận có attribution. Nguồn: reports/independent_acceptance/postgres_redis_checkout.png."),
            ("customer_checkout_unattributed.png", (180, 0, 1260, 330), "Hình A.2. Checkout fixture không có recommendation attribution; screenshot chỉ xác nhận thông báo kết quả hiển thị. Nguồn: reports/independent_acceptance/customer_checkout_unattributed.png."),
            ("merchant_analytics_after_checkout.png", (235, 0, 1400, 480), "Hình A.3. Dashboard analytics trong lần chạy ghi nhận 6 impressions, 1 click, 1 order và 21,75 GBP attributed revenue; đây là fixture local, không phải KPI production. Nguồn: reports/independent_acceptance/merchant_analytics_after_checkout.png."),
            ("netlify_local_checkout_guard.png", (180, 0, 1260, 330), "Hình A.4. Netlify CLI offline hiển thị checkout demo bị vô hiệu hóa; không phải bằng chứng hosted deployment. Nguồn: reports/independent_acceptance/netlify_local_checkout_guard.png."),
        ]
        crop_dir = Path(tempfile.gettempdir()) / "recopilot_course_report_evidence"
        crop_dir.mkdir(parents=True, exist_ok=True)
        for evidence_index, (filename, crop_box, label) in enumerate(evidence):
            if evidence_index == 2:
                doc.add_page_break()
            source = ROOT / "reports" / "independent_acceptance" / filename
            with Image.open(source) as screenshot:
                left, top, right, bottom = crop_box
                cropped = screenshot.crop((left, top, min(right, screenshot.width), min(bottom, screenshot.height)))
                crop_path = crop_dir / filename
                cropped.save(crop_path)
            figure(doc, crop_path, label, f"Ảnh chụp kiểm thử: {filename}", width=6.15)

        OUT.parent.mkdir(parents=True, exist_ok=True)
        doc.save(OUT)
    print(OUT)


if __name__ == "__main__":
    build()
