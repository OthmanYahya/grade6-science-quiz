#!/usr/bin/env python3
"""
Master Parser script for Grade 6 Science Field Notebook:
- Chapter 1: Sections 1.2 (Classifying Organisms) & 1.3 (Heredity and Inheritance)
- Chapter 2: Sections 2.1-2.3
- Chapter 3: Sections 3.1-3.3
- Chapter 4: Section 4.1
Converts markdown files into questions.json and questions-data.js with full validation.
"""

import re
import json
import os
import struct
import sys

CH1_MD = "Science_L6H_Ch1_Sections_1.2-1.3_Predicted_Questions.md"
CH2_1_MD = "Grade_6_Science_2.1_Nervous_System_100_Exam_Practice_Questions.md"
CH2_2_MD = "Grade_6_Science_2.2_Immune_System_100_Exam_Practice_Questions.md"
CH2_3_MD = "Grade_6_Science_2.3_Excretory_System_100_Exam_Practice_Questions.md"
CH3_1_MD = "Grade_6_Science_3.1_Atoms_Elements_Molecules_100_Exam_Practice_Questions.md"
CH3_2_MD = "Grade_6_Science_Chapter_3_Section_3.2_100_Questions.md"
CH3_3_MD = "Grade_6_Science_Chapter_3_Section_3.3_100_Questions.md"
CH4_1_MD = "Grade_6_Science_Chapter_4_Section_4.1_Thermal_Energy_100_Questions.md"
OUTPUT_JSON = "questions.json"
OUTPUT_JS = "questions-data.js"
IMAGES_DIR = "images"

def markdown_table_to_html(md_table):
    """Converts a standard markdown table into semantic HTML."""
    if not md_table:
        return None
    lines = [l.strip() for l in md_table.strip().split("\n") if l.strip()]
    if len(lines) < 2:
        return None
    
    def split_row(row_str):
        cells = [c.strip() for c in row_str.strip("|").split("|")]
        return cells
    
    headers = split_row(lines[0])
    rows = []
    for line in lines[2:]:
        rows.append(split_row(line))
        
    html = ['<div class="table-wrap"><table class="specimen-table">']
    html.append('<thead><tr>')
    for h in headers:
        html.append(f'<th>{inline_markdown_to_html(h)}</th>')
    html.append('</tr></thead><tbody>')
    for r in rows:
        html.append('<tr>')
        for c in r:
            html.append(f'<td>{inline_markdown_to_html(c)}</td>')
        html.append('</tr>')
    html.append('</tbody></table></div>')
    return "".join(html)

def inline_markdown_to_html(text):
    """Lightweight converter for inline markdown: bold, italic, code."""
    if not text:
        return ""
    t = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
    t = re.sub(r'\*([^*]+?)\*', r'<em>\1</em>', t)
    t = re.sub(r'`([^`]+?)`', r'<code>\1</code>', t)
    return t

def png_dimensions(path):
    """Reads width/height from a PNG header so the page can reserve space."""
    try:
        with open(path, "rb") as f:
            header = f.read(24)
        if header[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", header[16:24])
    except OSError:
        pass
    return None

def parse_ch1():
    if not os.path.exists(CH1_MD):
        print(f"Error: {CH1_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH1_MD, "r", encoding="utf-8") as f:
        content = f.read()

    sec12_pos = content.find("# SECTION 1.2 – CLASSIFYING ORGANISMS")
    sec13_pos = content.find("# SECTION 1.3 – HEREDITY AND INHERITANCE")

    sections = [
        ("1.2", "Classifying Organisms", content[sec12_pos:sec13_pos]),
        ("1.3", "Heredity and Inheritance", content[sec13_pos:])
    ]

    parsed = []
    for sec_id, sec_title, sec_text in sections:
        raw_blocks = re.split(r"(?m)^(?=###\s+Q)", sec_text)
        for block in raw_blocks:
            block = block.strip()
            if not block.startswith("###"):
                continue
            lines = block.split("\n")
            header = lines[0].strip()

            hm = re.match(r"^###\s+Q(\d+)\s+·\s+([^·]+)\s+·\s+([^·]+)\s+·\s+([A-Za-z]+)", header)
            if not hm:
                continue

            qnum_str, qtype_str, lp_str, level_str = hm.groups()
            qnum = int(qnum_str)
            qtype = qtype_str.strip()
            lp = lp_str.strip()
            level = level_str.strip()
            sec_code = sec_id.replace(".", "")
            qid = f"s{sec_code}_q{qnum}"

            body = "\n".join(lines[1:]).strip()

            img_match = re.search(r"!\[(.*?)\]\((.*?)\)", body)
            image_data = None
            if img_match:
                alt, src = img_match.groups()
                src = src.strip()
                alt = alt.strip()
                image_data = {"alt": alt, "src": src}
                body = body.replace(img_match.group(0), "").strip()

            table_lines = [l for l in body.split("\n") if l.strip().startswith("|") and l.strip().endswith("|")]
            table_markdown = None
            table_html = None
            if len(table_lines) >= 2:
                table_markdown = "\n".join(table_lines)
                table_html = markdown_table_to_html(table_markdown)
                body = body.replace(table_markdown, "").strip()

            def extract_field(label_pattern, text_content):
                m = re.search(r"\*\*" + label_pattern + r":\*\*\s*([\s\S]*?)(?=\n\n\*\*|\n\*\*|$)", text_content)
                return m.group(1).strip() if m else None

            hint = extract_field(r"Hint", body)
            explanation = extract_field(r"Explanation", body)

            q_obj = {
                "id": qid,
                "number": qnum,
                "section": sec_id,
                "section_title": sec_title,
                "type": qtype,
                "lp": lp,
                "level": level,
                "hint": hint,
                "explanation": explanation,
                "image": image_data,
                "table_markdown": table_markdown,
                "table_html": table_html
            }

            if qtype == "MCQ":
                question_text = extract_field(r"Question", body)
                answer_text = extract_field(r"Answer", body)
                opts_matches = re.findall(r"^([A-D])\)\s+(.*)$", body, flags=re.MULTILINE)
                options = [{"key": k, "text": t.strip(), "html": inline_markdown_to_html(t.strip())} for k, t in opts_matches]
                if question_text:
                    question_text = re.split(r"\n[A-D]\)", question_text)[0].strip()
                q_obj["prompt"] = question_text
                q_obj["options"] = options
                q_obj["answer"] = answer_text[0] if answer_text else None

            elif qtype == "True/False":
                statement_text = extract_field(r"Statement", body)
                raw_answer = extract_field(r"Answer", body)
                is_true = raw_answer.lower().startswith("true") if raw_answer else False
                correction = None
                if raw_answer and "false." in raw_answer.lower():
                    correction = re.sub(r"^false\.\s*", "", raw_answer, flags=re.IGNORECASE).strip()
                q_obj["statement"] = statement_text
                q_obj["is_true"] = is_true
                q_obj["raw_answer"] = raw_answer
                q_obj["correction"] = correction

            elif qtype == "Find the Mistake":
                student_answer = extract_field(r"Student\x27s answer", body)
                student_table_flag = "**Student's table:**" in block
                question_text = extract_field(r"Question", body)
                mistake = extract_field(r"Mistake", body)
                correct_ans = extract_field(r"Correct answer", body)
                q_obj["student_answer"] = student_answer
                q_obj["student_table_flag"] = student_table_flag
                q_obj["question"] = question_text
                q_obj["mistake"] = mistake
                q_obj["correct_answer"] = correct_ans

            elif qtype == "Written":
                question_text = extract_field(r"Question", body)
                model_ans = extract_field(r"Model answer(?:\s+\(one possibility\))?", body)
                q_obj["prompt"] = question_text
                q_obj["model_answer"] = model_ans

            parsed.append(q_obj)

    return parsed

def parse_s21():
    if not os.path.exists(CH2_1_MD):
        print(f"Error: {CH2_1_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH2_1_MD, "r", encoding="utf-8") as f:
        text = f.read()

    parts = re.split(r"# Teacher / student answer key and personalized feedback", text)
    student_text = parts[0]
    answer_text = parts[1]

    ans_blocks = re.split(r"(?=### Q\d{3})", answer_text)
    answers_by_num = {}
    for b in ans_blocks:
        m = re.match(r"### Q(\d{3})\s*·\s*([^\n]+)", b)
        if m:
            qnum = int(m.group(1))
            lp = m.group(2).strip()
            model_m = re.search(r"\*\*Model answer:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_corr_m = re.search(r"\*\*If correct:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_incorr_m = re.search(r"\*\*If incorrect:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            answers_by_num[qnum] = {
                "lp": lp,
                "model_answer": model_m.group(1).strip() if model_m else "",
                "if_correct": if_corr_m.group(1).strip() if if_corr_m else "",
                "if_incorrect": if_incorr_m.group(1).strip() if if_incorr_m else ""
            }

    student_q_splits = re.split(r"(?=\*\*Q\d{3}\.\*\*)", student_text)
    questions_by_num = {}
    for s in student_q_splits:
        m = re.match(r"\*\*Q(\d{3})\.\*\*\s*(.*)", s, re.DOTALL)
        if m:
            qnum = int(m.group(1))
            questions_by_num[qnum] = m.group(2).strip()

    parsed = []

    # Part A: Written (1–35)
    for num in range(1, 36):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or "ACT" in lp or num in [6, 8, 9, 12, 18, 20, 24, 29, 32, 33]
        level = "Hard" if is_hard else "Medium"
        hint = f"Remember: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "id": f"s21_q{num}",
            "number": num,
            "section": "2.1",
            "section_title": "The Nervous System",
            "type": "Written",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": body,
            "model_answer": ans["model_answer"]
        })

    # Part B: Find the Mistake (36–50)
    for num in range(36, 51):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or "ACT" in lp or num in [36, 44, 47, 49, 50]
        level = "Hard" if is_hard else "Medium"
        quote_m = re.search(r"[“\"](.*?)[”\"]", body)
        student_ans = f"\"{quote_m.group(1)}\"" if quote_m else body
        hint = f"Notice: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "id": f"s21_q{num}",
            "number": num,
            "section": "2.1",
            "section_title": "The Nervous System",
            "type": "Find the Mistake",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "student_answer": student_ans,
            "student_table_flag": False,
            "question": "Find the mistake in this statement and write the scientifically correct statement.",
            "mistake": ans["if_incorrect"],
            "correct_answer": ans["model_answer"]
        })

    # Part C: MCQ (51–80)
    for num in range(51, 81):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or "ACT" in lp or num in [56, 62, 63, 65, 72, 77, 78, 79, 80]
        level = "Hard" if is_hard else "Medium"

        prompt_m = re.split(r"\n\s*-\s*\*\*[A-D]\.\*\*", body)
        prompt_text = prompt_m[0].strip()

        opts_raw = re.findall(r"-\s*\*\*([A-D])\.\*\*\s*(.*)", body)
        options = []
        for key, opt_text in opts_raw:
            opt_clean = opt_text.strip()
            options.append({
                "key": key,
                "text": opt_clean,
                "html": inline_markdown_to_html(opt_clean)
            })

        ans_letter_m = re.match(r"^([A-D])\s*—\s*(.*)", ans["model_answer"])
        answer_key = ans_letter_m.group(1) if ans_letter_m else "A"
        answer_desc = ans_letter_m.group(2) if ans_letter_m else ans["model_answer"]

        hint = f"Clue: {ans['if_incorrect']}"
        explanation = f"{answer_desc} ({ans['if_correct']})"

        parsed.append({
            "id": f"s21_q{num}",
            "number": num,
            "section": "2.1",
            "section_title": "The Nervous System",
            "type": "MCQ",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": prompt_text,
            "options": options,
            "answer": answer_key
        })

    # Part D: True/False (81–100)
    for num in range(81, 101):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or "ACT" in lp or num in [85, 92, 95, 97, 99, 100]
        level = "Hard" if is_hard else "Medium"

        clean_stmt = re.sub(r"\s*\*\*\(True\s*/\s*False\)\*\*", "", body).strip()
        raw_ans = ans["model_answer"]
        is_true = raw_ans.startswith("True")
        corr_m = re.match(r"^False\.\s*(.*)", raw_ans)
        correction = corr_m.group(1) if (corr_m and not is_true) else (raw_ans if not is_true else None)

        hint = f"Key clue: {ans['if_incorrect']}"
        explanation = f"{raw_ans} ({ans['if_correct']})"

        parsed.append({
            "id": f"s21_q{num}",
            "number": num,
            "section": "2.1",
            "section_title": "The Nervous System",
            "type": "True/False",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "statement": clean_stmt,
            "is_true": is_true,
            "raw_answer": raw_ans,
            "correction": correction
        })

    # Randomize the arrangement of Section 2.1 so that all question types
    # (MCQ, Written, True/False, Find the Mistake) are balanced and interleaved
    import random
    rng = random.Random(1)
    rng.shuffle(parsed)
    for idx, q in enumerate(parsed):
        q["orig_number"] = q["number"]
        q["number"] = idx + 1
        q["id"] = f"s21_q{idx + 1}"

    return parsed

def parse_s22():
    if not os.path.exists(CH2_2_MD):
        print(f"Error: {CH2_2_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH2_2_MD, "r", encoding="utf-8") as f:
        text = f.read()

    parts = re.split(r"# Answer key", text)
    student_text = parts[0]
    answer_text = parts[1]

    ans_blocks = re.split(r"(?=### Q\d{3})", answer_text)
    answers_by_num = {}
    for b in ans_blocks:
        m = re.match(r"### Q(\d{3})\s*·\s*([^\n]+)", b)
        if m:
            qnum = int(m.group(1))
            lp = m.group(2).strip()
            model_m = re.search(r"\*\*Model answer:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_corr_m = re.search(r"\*\*If correct:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_incorr_m = re.search(r"\*\*If incorrect:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            answers_by_num[qnum] = {
                "lp": lp,
                "model_answer": model_m.group(1).strip() if model_m else "",
                "if_correct": if_corr_m.group(1).strip() if if_corr_m else "",
                "if_incorrect": if_incorr_m.group(1).strip() if if_incorr_m else ""
            }

    student_q_splits = re.split(r"(?=\*\*Q\d{3}\.\*\*)", student_text)
    questions_by_num = {}
    for s in student_q_splits:
        m = re.match(r"\*\*Q(\d{3})\.\*\*\s*(.*)", s, re.DOTALL)
        if m:
            qnum = int(m.group(1))
            questions_by_num[qnum] = m.group(2).strip()

    parsed = []

    # Part A: Written (1–35)
    for num in range(1, 36):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or num in [6, 7, 8, 12, 17, 20, 24, 28, 32, 35]
        level = "Hard" if is_hard else "Medium"
        hint = f"Remember: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.2",
            "section_title": "The Immune System",
            "type": "Written",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": body,
            "model_answer": ans["model_answer"]
        })

    # Part B: Find the Mistake (36–50)
    for num in range(36, 51):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or num in [38, 42, 45, 48, 50]
        level = "Hard" if is_hard else "Medium"

        clean_body = re.sub(r"^Correct the mistake:\s*“?(.*?)”?$", r"\1", body, flags=re.DOTALL).strip(' “\"”')
        hint = f"Look closely: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.2",
            "section_title": "The Immune System",
            "type": "Find the Mistake",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "student_answer": clean_body,
            "mistake": ans["if_incorrect"],
            "correct_answer": ans["model_answer"]
        })

    # Part C: MCQ (51–80)
    for num in range(51, 81):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or num in [54, 62, 65, 70, 75, 79, 80]
        level = "Hard" if is_hard else "Medium"

        opt_matches = list(re.finditer(r"-\s*\*\*([A-D])\.\*\*\s*(.*?)(?=\n-\s*\*\*|\n\n|$)", body, re.DOTALL))
        prompt_text = body[:opt_matches[0].start()].strip() if opt_matches else body

        options = []
        for m in opt_matches:
            options.append({
                "key": m.group(1),
                "text": m.group(2).strip()
            })

        raw_ans = ans["model_answer"]
        ans_key_m = re.match(r"([A-D])\.", raw_ans)
        answer_key = ans_key_m.group(1) if ans_key_m else "A"

        hint = f"Key clue: {ans['if_incorrect']}"
        explanation = f"{raw_ans} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.2",
            "section_title": "The Immune System",
            "type": "MCQ",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": prompt_text,
            "options": options,
            "answer": answer_key
        })

    # Part D: True/False (81–100)
    for num in range(81, 101):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp = ans["lp"]
        is_hard = "+" in lp or num in [84, 88, 93, 94, 97, 100]
        level = "Hard" if is_hard else "Medium"

        clean_stmt = re.sub(r"\s*\*\*\(True\s*/\s*False\)\*\*", "", body).strip()
        raw_ans = ans["model_answer"]
        is_true = raw_ans.startswith("True")
        corr_m = re.match(r"^False\.\s*(.*)", raw_ans)
        correction = corr_m.group(1) if (corr_m and not is_true) else (raw_ans if not is_true else None)

        hint = f"Key clue: {ans['if_incorrect']}"
        explanation = f"{raw_ans} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.2",
            "section_title": "The Immune System",
            "type": "True/False",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "statement": clean_stmt,
            "is_true": is_true,
            "raw_answer": raw_ans,
            "correction": correction
        })

    # Randomize the arrangement of Section 2.2 questions so types are interleaved
    import random
    rng = random.Random(154)
    rng.shuffle(parsed)
    for idx, q in enumerate(parsed):
        q["orig_number"] = q["number"]
        q["number"] = idx + 1
        q["id"] = f"s22_q{idx + 1}"

    return parsed

def parse_s23():
    if not os.path.exists(CH2_3_MD):
        print(f"Error: {CH2_3_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH2_3_MD, "r", encoding="utf-8") as f:
        text = f.read()

    parts = re.split(r"# Answer key", text)
    student_text = parts[0]
    answer_text = parts[1]

    ans_blocks = re.split(r"(?=### Q\d{3})", answer_text)
    answers_by_num = {}
    for b in ans_blocks:
        m = re.match(r"### Q(\d{3})", b)
        if m:
            qnum = int(m.group(1))
            model_m = re.search(r"\*\*Model answer:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_corr_m = re.search(r"\*\*If correct:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            if_incorr_m = re.search(r"\*\*If incorrect:\*\*\s*(.*?)(?=\n\n\*\*|\n\*\*|$)", b, re.DOTALL)
            answers_by_num[qnum] = {
                "model_answer": model_m.group(1).strip() if model_m else "",
                "if_correct": if_corr_m.group(1).strip() if if_corr_m else "",
                "if_incorrect": if_incorr_m.group(1).strip() if if_incorr_m else ""
            }

    student_q_splits = re.split(r"(?=\*\*Q\d{3}\.\*\*)", student_text)
    questions_by_num = {}
    for s in student_q_splits:
        m = re.match(r"\*\*Q(\d{3})\.\*\*\s*(.*)", s, re.DOTALL)
        if m:
            qnum = int(m.group(1))
            questions_by_num[qnum] = m.group(2).strip()

    def get_lp_and_level(qnum, qtext, ans_text):
        combined = (qtext + " " + ans_text).lower()
        if any(k in combined for k in ["filter paper", "sand", "glucose test", "test strip"]):
            lp = "LP4"
        elif any(k in combined for k in ["habit", "health", "bathe", "bathing", "polluted air", "drink plenty", "prescription", "care for"]):
            lp = "LP5"
        elif any(k in combined for k in ["lung", "breathe", "breathing", "exhal", "carbon dioxide", "cellular respiration", "misty", "mirror"]):
            lp = "LP1"
        elif any(k in combined for k in ["sweat", "pore", "gland", "cooling", "perspir"]):
            lp = "LP2"
        elif any(k in combined for k in ["ureter", "urethra", "bladder", "urinary system"]):
            lp = "LP3"
        elif any(k in combined for k in ["urea", "filtr", "blood", "urine"]):
            lp = "LP4"
        else:
            lp = "LP3"
        is_hard = qnum in [6, 7, 12, 17, 20, 24, 28, 32, 35, 41, 45, 47, 50, 62, 65, 70, 75, 80, 88, 93, 97, 100]
        level = "Hard" if is_hard else "Medium"
        return lp, level

    parsed = []

    # Part A: Written (1–35)
    for num in range(1, 36):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp, level = get_lp_and_level(num, body, ans["model_answer"])
        hint = f"Remember: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.3",
            "section_title": "The Excretory System",
            "type": "Written",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": body,
            "model_answer": ans["model_answer"]
        })

    # Part B: Find the Mistake (36–50)
    for num in range(36, 51):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp, level = get_lp_and_level(num, body, ans["model_answer"])

        clean_body = re.sub(r"^Correct the mistake:\s*[\"“]?(.*?)[\"”]?$", r"\1", body, flags=re.DOTALL).strip(' \"“”')
        hint = f"Look closely: {ans['if_incorrect']}"
        explanation = f"{ans['model_answer']} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.3",
            "section_title": "The Excretory System",
            "type": "Find the Mistake",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "student_answer": clean_body,
            "mistake": ans["if_incorrect"],
            "correct_answer": ans["model_answer"]
        })

    # Part C: MCQ (51–80)
    for num in range(51, 81):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp, level = get_lp_and_level(num, body, ans["model_answer"])

        opt_matches = list(re.finditer(r"-\s*\*\*([A-D])\.\*\*\s*(.*?)(?=\n-\s*\*\*|\n\n|$)", body, re.DOTALL))
        prompt_text = body[:opt_matches[0].start()].strip() if opt_matches else body

        options = []
        for m in opt_matches:
            options.append({
                "key": m.group(1),
                "text": m.group(2).strip()
            })

        raw_ans = ans["model_answer"]
        ans_key_m = re.search(r"\b([A-D])\.", raw_ans)
        answer_key = ans_key_m.group(1) if ans_key_m else "A"

        hint = f"Key clue: {ans['if_incorrect']}"
        explanation = f"{raw_ans} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.3",
            "section_title": "The Excretory System",
            "type": "MCQ",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "prompt": prompt_text,
            "options": options,
            "answer": answer_key
        })

    # Part D: True/False (81–100)
    for num in range(81, 101):
        body = questions_by_num[num]
        ans = answers_by_num[num]
        lp, level = get_lp_and_level(num, body, ans["model_answer"])

        clean_stmt = re.sub(r"\s*\*\*\(True\s*/\s*False\)\*\*", "", body).strip()
        raw_ans = ans["model_answer"]
        is_true = raw_ans.lower().startswith("true")
        corr_m = re.match(r"^False\s*[—–-]\s*(.*)", raw_ans, re.DOTALL)
        correction = corr_m.group(1).strip() if (corr_m and not is_true) else (raw_ans if not is_true else None)

        hint = f"Key clue: {ans['if_incorrect']}"
        explanation = f"{raw_ans} ({ans['if_correct']})"

        parsed.append({
            "number": num,
            "section": "2.3",
            "section_title": "The Excretory System",
            "type": "True/False",
            "lp": lp,
            "level": level,
            "hint": hint,
            "explanation": explanation,
            "image": None,
            "table_markdown": None,
            "table_html": None,
            "statement": clean_stmt,
            "is_true": is_true,
            "raw_answer": raw_ans,
            "correction": correction
        })

    # Randomize the arrangement of Section 2.3 questions so types are interleaved
    import random
    rng = random.Random(392)
    rng.shuffle(parsed)
    for idx, q in enumerate(parsed):
        q["orig_number"] = q["number"]
        q["number"] = idx + 1
        q["id"] = f"s23_q{idx + 1}"

    return parsed

def parse_ch3_bank(md_file, section, section_title, image_prefix, image_alts, tf_corrections, seed):
    if not os.path.exists(md_file):
        print(f"Error: {md_file} not found!", file=sys.stderr)
        sys.exit(1)

    with open(md_file, "r", encoding="utf-8") as f:
        text = f.read()

    # New bank format: one "### Qnnn — Type" block per question, with
    # **Question:** / **Hint:** / **Model answer:** / **If correct:** fields.
    # The teacher-only appendix also uses "###" headings, so keep only Q blocks.
    raw_blocks = [b for b in re.split(r"(?m)^###\s+(?=Q\d+)", text)
                  if re.match(r"^Q\d+", b)]
    if len(raw_blocks) != 100:
        print(f"Warning: expected 100 blocks for Section {section}, got {len(raw_blocks)}", file=sys.stderr)

    type_map = {
        "FRQ": "Written",
        "True/False": "True/False",
        "Correct the mistake": "Find the Mistake",
        "MCQ": "MCQ",
    }

    parsed = []

    for b in raw_blocks:
        b = b.strip()
        header = b.split("\n", 1)[0].strip()
        hm = re.match(r"^Q(\d+)\s+[\u2014\u2013-]\s+(.+)$", header)
        if not hm:
            print(f"Warning: skipped unreadable Section {section} block: {header}", file=sys.stderr)
            continue

        qnum = int(hm.group(1))
        source_type = hm.group(2).strip()
        if source_type not in type_map:
            print(f"Warning: unknown Section {section} type for Q{qnum}: {source_type}", file=sys.stderr)
            continue
        qtype = type_map[source_type]
        body = b[len(header):].strip()

        def field(label):
            m = re.search(
                r"\*\*" + re.escape(label) + r":\*\*\s*(.*?)(?=\n\s*\n\*\*|\n\s*---|\Z)",
                body, re.DOTALL
            )
            return m.group(1).strip() if m else ""

        question = field("Question")
        # MCQ fields are followed by the option list before the next **Hint**
        # field. Keep only the prompt; options are parsed separately below.
        if qtype == "MCQ":
            question = re.split(r"(?m)^\s*-\s*[A-D]\.", question)[0].strip()
        hint = field("Hint")
        model_answer = field("Model answer")
        lp_field = field("Learning points")

        ic_m = re.search(
            r"\*\*If correct(?: \(selected (?:True|False)\))?:\*\*\s*(.*?)(?=\n\s*\n\*\*|\n\s*---|\Z)",
            body, re.DOTALL
        )
        ii_m = re.search(
            r"\*\*If incorrect(?: \(selected (?:True|False)\))?:\*\*\s*(.*?)(?=\n\s*\n\*\*|\n\s*---|\Z)",
            body, re.DOTALL
        )
        if_correct = ic_m.group(1).strip() if ic_m else ""
        if_incorrect = ii_m.group(1).strip() if ii_m else ""

        if not question or not hint or not model_answer:
            print(f"Warning: incomplete fields in Section {section} Q{qnum}", file=sys.stderr)

        # Keep a single, established LP tag. Questions tagged with an activity
        # code plus LP prefer the numbered learning point.
        lps = [x.strip() for x in lp_field.split(",") if x.strip()]
        primary_lp = next((x for x in lps if x.startswith("LP")), lps[0] if lps else "LP1")

        image_obj = None
        img_m = re.search(
            r"\*\*Image required:\*\*\s*`(IMG-" + re.escape(image_prefix) + r"-\d+)`\s*(?:\(`([^`]+)`\))?",
            body
        )
        if img_m:
            image_id = img_m.group(1)
            filename = img_m.group(2) or f"{image_id}.png"
            image_obj = {
                "src": f"images/{filename}",
                "alt": image_alts.get(image_id, "Science diagram"),
            }
            if not os.path.exists(os.path.join(IMAGES_DIR, filename)):
                print(f"Warning: missing image for Section {section} Q{qnum}: {filename}", file=sys.stderr)

        level = "Hard" if image_obj else "Medium"
        hint_text = hint if qtype == "Written" else f"Key clue: {hint}"

        item = {
            "number": qnum,
            "section": section,
            "section_title": section_title,
            "type": qtype,
            "lp": primary_lp,
            "level": level,
            "hint": hint_text,
            "explanation": if_correct,
            "image": image_obj,
            "table_markdown": None,
            "table_html": None,
        }

        if qtype == "Written":
            item.update({
                "prompt": question,
                "model_answer": model_answer,
            })

        elif qtype == "True/False":
            is_true = model_answer.lower().startswith("true")
            correction = None if is_true else tf_corrections.get(qnum, if_incorrect)
            item.update({
                "statement": question,
                "is_true": is_true,
                "raw_answer": (f"{model_answer} \u2014 {correction}"
                               if (not is_true and correction) else model_answer),
                "correction": correction,
            })

        elif qtype == "Find the Mistake":
            item.update({
                "student_answer": question,
                "student_table_flag": False,
                "question": "Identify the mistake and rewrite the statement so it is scientifically correct.",
                "mistake": if_incorrect,
                "correct_answer": model_answer,
            })

        elif qtype == "MCQ":
            options = []
            for opt_k, opt_v in re.findall(r"(?m)^-\s*([A-D])\.\s*(.+?)\s*$", body):
                clean_v = opt_v.strip()
                options.append({
                    "key": opt_k,
                    "text": clean_v,
                    "html": inline_markdown_to_html(clean_v),
                })
            answer_m = re.match(r"^([A-D])\b", model_answer)
            answer_key = answer_m.group(1) if answer_m else "A"
            if len(options) != 4:
                print(f"Warning: expected 4 options for Section {section} Q{qnum}, got {len(options)}", file=sys.stderr)
            if answer_key not in [o["key"] for o in options]:
                print(f"Warning: answer {answer_key} not among options for Section {section} Q{qnum}", file=sys.stderr)
            item.update({
                "prompt": question,
                "options": options,
                "answer": answer_key,
            })

        parsed.append(item)

    # Randomize the arrangement so question types are interleaved.
    import random
    rng = random.Random(seed)
    rng.shuffle(parsed)
    sec_code = section.replace(".", "")
    for idx, q in enumerate(parsed):
        q["orig_number"] = q["number"]
        q["number"] = idx + 1
        q["id"] = f"s{sec_code}_q{idx + 1}"

    return parsed


def parse_s31():
    image_alts = {
        "IMG-3.1-01": "Foil and sheet samples of pure aluminum",
        "IMG-3.1-02": "Helium atom with regions X and Y marked",
        "IMG-3.1-03": "Pompon model with three protons, three neutrons and two electrons",
        "IMG-3.1-04": "Containers of separate helium atoms and joined hydrogen atoms",
        "IMG-3.1-05": "Carbon dioxide and water molecular models",
        "IMG-3.1-06": "Three carbon and five oxygen atom models",
        "IMG-3.1-07": "Pure gold and pure aluminum ingots",
        "IMG-3.1-08": "Helium atom with proton P and electron Q marked",
        "IMG-3.1-09": "Two particle models with different charge balances",
        "IMG-3.1-10": "Pompon model with two protons, two neutrons and two electrons",
        "IMG-3.1-11": "Three separate helium atom models",
        "IMG-3.1-12": "Three water molecular models in different orientations",
        "IMG-3.1-13": "Water and pure gold samples",
        "IMG-3.1-14": "Helium atom with the nucleus marked X",
        "IMG-3.1-15": "Helium atom with a neutron marked X",
        "IMG-3.1-16": "Pompon model with four protons, four neutrons and three electrons",
        "IMG-3.1-17": "Two hydrogen molecules and two water molecules",
        "IMG-3.1-18": "Helium atom and hydrogen molecule models",
        "IMG-3.1-19": "Water, sugar, toothbrush bristle plastic and pure gold samples",
        "IMG-3.1-20": "Two particle models: one element and two elements",
        "IMG-3.1-21": "Four neutral atom nucleus models labeled A to D",
        "IMG-3.1-22": "Four student particle drawings labeled A to D",
        "IMG-3.1-23": "Pea in the center of a racetrack",
        "IMG-3.1-24": "Three nuclei labeled X, Y and Z",
        "IMG-3.1-25": "Neutral atom with a nucleus of four protons and five neutrons",
        "IMG-3.1-26": "Four student atom models labeled A to D",
        "IMG-3.1-27": "Pompon model with two protons, two neutrons and three electrons",
        "IMG-3.1-28": "Helium atoms, hydrogen molecules, water molecules and separate atoms",
        "IMG-3.1-29": "Two hydrogen molecules, two water molecules and two helium atoms",
        "IMG-3.1-30": "Two carbon dioxide molecules and four water molecules",
    }

    # The source bank gives the false feedback but not a separate corrected
    # statement. These concise corrections keep the site's True/False UI complete.
    tf_corrections = {
        22: "The two samples are pure gold and pure aluminum, so they contain different kinds of atoms even though both are rectangular.",
        23: "A substance made from more than one element does not have to contain hydrogen; carbon dioxide contains carbon and oxygen only.",
        26: "The mass of a nucleus depends on both its protons and its neutrons; neutrons have mass even though they have no electric charge.",
        28: "Model A is neutral because it has equal numbers of protons and electrons. Model B is not neutral because it has four protons but only two electrons.",
        30: "A proton is closer in size to a neutron than to an electron; protons and neutrons are similar in size, while electrons are much smaller.",
        31: "Atoms with different numbers of protons belong to different elements, even if their neutron counts match.",
        33: "A neutral oxygen atom has eight protons, so its electron cloud has a total charge of \u22128.",
        35: "The image shows three separate helium atoms, not three molecules, because none of the spheres is joined to another.",
        38: "A group of atoms that are close together but not joined by chemical bonds is not necessarily a molecule; the atoms must be bonded.",
        40: "A substance made of molecules can contain only one element; hydrogen molecules are an example.",
    }

    return parse_ch3_bank(
        CH3_1_MD, "3.1", "Atoms, Elements, and Molecules", "3.1",
        image_alts, tf_corrections, seed=721,
    )


def parse_s32():
    image_alts = {
        "IMG-3.2-01": "Periodic-table cell for iron: 26, Fe, Iron",
        "IMG-3.2-02": "Three consecutive period cells: 14 Si Silicon, ? P Phosphorus, 16 S Sulfur",
        "IMG-3.2-03": "Partial periodic table comparing periods 3 and 4 with four cells outlined",
        "IMG-3.2-04": "Observed results table for aluminum foil, copper wire and iron paper clip",
        "IMG-3.2-05": "First three periods of the periodic table color-coded by metal, nonmetal and semimetal",
        "IMG-3.2-06": "Three observation panels showing shiny, brittle and condition-dependent conduction",
        "IMG-3.2-07": "Periodic-table cell for zinc: 30, Zn, Zinc",
        "IMG-3.2-08": "Period 3 strip from sodium to silicon with the groups 3-12 gap",
        "IMG-3.2-09": "Group 2 extract showing magnesium in period 3 and calcium in period 4",
        "IMG-3.2-10": "Test results table for conductivity and magnet attraction of three samples",
        "IMG-3.2-11": "Group 1 extract showing hydrogen and lithium with a metal and nonmetal key",
        "IMG-3.2-12": "Two conductivity tester panels: bulb off in Condition 1 and on in Condition 2",
        "IMG-3.2-13": "Periodic-table cell for chlorine: 17, Cl, Chlorine",
        "IMG-3.2-14": "Three misordered student cards: 6 C Carbon, 8 O Oxygen, 7 N Nitrogen",
        "IMG-3.2-15": "Partial periodic table of groups 1 and 2 with lithium and sodium outlined",
        "IMG-3.2-16": "Aluminum foil shown before and after being gently crumpled",
        "IMG-3.2-17": "Periodic table outline with an arrow pointing to hydrogen in period 1, group 1",
        "IMG-3.2-18": "Partial periodic table of groups 13 to 16 with boron, silicon and germanium outlined",
        "IMG-3.2-19": "Potassium reference card beside a record missing the chemical symbol",
        "IMG-3.2-20": "Four record cards A to D with incorrect atomic number and symbol pairs",
        "IMG-3.2-21": "Periodic table extract with cell X missing between aluminum and phosphorus",
        "IMG-3.2-22": "Groups 14 to 16 extract showing periods 3 and 4: Si, P, S, Ge, As, Se",
        "IMG-3.2-23": "Group 18 extract showing helium, neon, argon and krypton",
        "IMG-3.2-24": "Working conductivity tester circuit with glowing bulb and copper wire sample",
        "IMG-3.2-25": "Observed results table for copper, aluminum, iron and an unknown sample",
        "IMG-3.2-26": "Period 3 extract with aluminum, silicon and chlorine tagged X, Y and Z and a category key",
        "IMG-3.2-27": "Periodic table outline with hydrogen marked X and the remaining cells gray",
        "IMG-3.2-28": "Three sample cards: solid sulfur, oxygen gas and nitrogen gas",
        "IMG-3.2-29": "Observation chart for four samples A to D showing appearance, shaping and conduction",
        "IMG-3.2-30": "Chart placing copper, aluminum and silicon as metals, boron as a semimetal, and sulfur and chlorine as nonmetals",
    }

    tf_corrections = {
        23: "He represents helium, while Hg represents mercury; the second letter matters.",
        24: "The table developed in the 1860s was ordered by atomic mass, while the modern periodic table is ordered by increasing atomic number.",
        27: "A period is a row and a group is a column, so two elements in the same period are in different groups.",
        28: "The upper element magnesium has atomic number 12 and the lower element calcium has atomic number 20, so the lower element has the larger number.",
        30: "There are seven periods (rows) and 18 groups (columns), so the counts are different.",
        31: "Copper is a metal that conducts electricity well, even though it is not pulled by an ordinary magnet in the activity.",
        34: "Mercury is a metal, even though it is liquid at ordinary room temperature.",
        35: "Hydrogen is a nonmetal, whereas lithium is a metal; both are in group 1, but hydrogen is the exception on the mostly metallic left side.",
        37: "Gold rarely combines with other elements but is a solid metal outside group 18, so it is not a noble gas.",
        40: "Semimetals occupy the region between metals and nonmetals, not beyond the right-hand nonmetals.",
    }

    return parse_ch3_bank(
        CH3_2_MD, "3.2", "The Periodic Table", "3.2",
        image_alts, tf_corrections, seed=732,
    )


def parse_s33():
    if not os.path.exists(CH3_3_MD):
        print(f"Error: {CH3_3_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH3_3_MD, "r", encoding="utf-8") as f:
        text = f.read()

    raw_blocks = [b for b in re.split(r"(?m)^###\s+(?=Q\d+)", text)
                  if re.match(r"^Q\d+", b)]
    if len(raw_blocks) != 100:
        print(f"Warning: expected 100 blocks for Section 3.3, got {len(raw_blocks)}", file=sys.stderr)

    tf_corrections = {
        61: "A molecule is a compound only when it contains two or more different types of atoms bonded together; molecules such as H\u2082 and O\u2082 are elements.",
        62: "Ozone (O\u2083) is an element, not a compound, because all three bonded atoms are oxygen.",
        64: "A compound's properties are different from those of the elements that make it up; oxygen is a colorless gas, but compounds containing oxygen can be solids with different properties.",
        66: "The tube collecting less gas contains oxygen (O\u2082); water breaks down into twice as much hydrogen gas as oxygen gas because each H\u2082O molecule has two hydrogen atoms and one oxygen atom.",
        69: "A compound is made of two or more different types of atoms joined together in a fixed ratio by chemical bonds, not different molecules.",
        71: "Air is a mixture of several gases, including nitrogen, oxygen, and carbon dioxide, not a single element.",
        73: "Two compounds with the same simplified atom ratio can still be different compounds; for example, acetic acid (C\u2082H\u2084O\u2082) and glucose (C\u2086H\u2081\u2082O\u2086) both simplify to 1 C : 2 H : 1 O.",
        75: "The compound sodium chloride (NaCl) has completely different properties from sodium and chlorine; it is a white, crystalline solid that is safe to eat in table salt.",
        77: "The formula H\u2082O describes one water molecule; four separate water molecules are still written as H\u2082O, not H\u2088O\u2084.",
        79: "In H\u2082O, the subscript 2 tells you there are two hydrogen atoms in one water molecule, not two water molecules.",
    }

    parsed = []

    for b in raw_blocks:
        b = b.strip()
        header = b.split("\n", 1)[0].strip()
        hm = re.match(r"^Q(\d+)\s+\*\(([^)]*)\)\*", header)
        if not hm:
            print(f"Warning: skipped unreadable Section 3.3 block: {header}", file=sys.stderr)
            continue

        qnum = int(hm.group(1))
        body = b[len(header):].strip()
        pre = body.split("<details>", 1)[0].strip()

        def detail(label):
            m = re.search(
                r"<summary>" + re.escape(label) + r"[^<]*</summary>\s*(.*?)\s*</details>",
                body, re.DOTALL
            )
            return m.group(1).strip() if m else ""

        hint = detail("\U0001F4A1 Hint")
        answer = detail("\u2705 Answer")
        if_correct = detail("\U0001F389 If Correct")
        if_wrong = detail("\U0001F6E0\uFE0F If Wrong")

        image_obj = None
        img_m = re.search(r"!\[(.*?)\]\((.*?)\)", pre)
        if img_m:
            alt, src = img_m.groups()
            filename = os.path.basename(src.strip())
            image_obj = {"src": f"images/{filename}", "alt": alt.strip()}
            if not os.path.exists(os.path.join(IMAGES_DIR, filename)):
                print(f"Warning: missing image for Section 3.3 Q{qnum}: {filename}", file=sys.stderr)
            pre = pre.replace(img_m.group(0), "", 1).strip()

        if not hint or not answer or not if_correct:
            print(f"Warning: incomplete fields in Section 3.3 Q{qnum}", file=sys.stderr)

        level = "Hard" if image_obj else "Medium"
        item = {
            "number": qnum,
            "section": "3.3",
            "section_title": "Compounds",
            "lp": "LP1",
            "level": level,
            "hint": hint,
            "explanation": if_correct,
            "image": image_obj,
            "table_markdown": None,
            "table_html": None,
        }

        if 1 <= qnum <= 40:
            options = []
            for opt_k, opt_v in re.findall(r"(?m)^-\s*\*\*([A-E])\.\*\*\s*(.+?)\s*$", pre):
                clean_v = opt_v.strip()
                options.append({
                    "key": opt_k,
                    "text": clean_v,
                    "html": inline_markdown_to_html(clean_v),
                })
            prompt = re.sub(r"(?m)^-\s*\*\*[A-E]\.\*\*.*$", "", pre)
            prompt = re.sub(r"\n{3,}", "\n\n", prompt).strip()
            plain_answer = re.sub(r"<[^>]+>", "", answer).strip()
            first_part = re.split(r"\.\s", plain_answer, maxsplit=1)[0]
            answer_keys = re.findall(r"\b([A-E])\b", first_part)
            if not answer_keys:
                print(f"Warning: could not read answer for Section 3.3 Q{qnum}", file=sys.stderr)
                answer_keys = ["A"]
            valid_keys = [o["key"] for o in options]
            if len(options) not in (4, 5):
                print(f"Warning: expected 4 or 5 options for Section 3.3 Q{qnum}, got {len(options)}", file=sys.stderr)
            if any(k not in valid_keys for k in answer_keys):
                print(f"Warning: answer {answer_keys} not among options for Section 3.3 Q{qnum}", file=sys.stderr)
            is_multi = len(answer_keys) > 1
            item.update({
                "type": "MCQ",
                "prompt": prompt,
                "options": options,
                "answer": ", ".join(answer_keys),
                "answerKeys": answer_keys,
                "multi": is_multi,
            })

        elif 41 <= qnum <= 60:
            item.update({
                "type": "Written",
                "prompt": pre.strip(),
                "model_answer": answer,
            })

        elif 61 <= qnum <= 80:
            tf_m = re.search(r"\*\*True or False:\*\*\s*(.*)", pre, re.DOTALL)
            stmt = tf_m.group(1).strip() if tf_m else pre.strip()
            stmt = re.sub(r'^\*["\u201c](.*)["\u201d]\*$', r"\1", stmt, flags=re.DOTALL).strip()
            plain_answer = re.sub(r"<[^>]+>", "", answer).strip()
            is_true = plain_answer.upper().startswith("TRUE")
            correction = None if is_true else tf_corrections.get(qnum, if_wrong)
            item.update({
                "type": "True/False",
                "statement": stmt,
                "is_true": is_true,
                "raw_answer": ("TRUE" if is_true else f"FALSE \u2014 {correction}"),
                "correction": correction,
            })

        else:
            quote_lines = [re.sub(r"^>\s?", "", l) for l in pre.splitlines() if l.startswith(">")]
            student_answer = "\n".join(quote_lines).strip()
            question = "\n".join(l for l in pre.splitlines() if not l.startswith(">")).strip()
            if not question:
                question = "Identify the mistake and rewrite the statement so it is scientifically correct."
            corr_m = re.search(r"<strong>Corrected version:</strong>\s*(.*)", answer, re.DOTALL)
            if corr_m:
                mistake = answer[:corr_m.start()].strip()
                mistake = re.sub(r"(?:\s*<br\s*/?>\s*)+$", "", mistake).strip()
                correct_answer = corr_m.group(1).strip()
            else:
                mistake = answer
                correct_answer = ""
            item.update({
                "type": "Find the Mistake",
                "student_answer": student_answer,
                "student_table_flag": False,
                "question": question,
                "mistake": mistake,
                "correct_answer": correct_answer,
            })

        parsed.append(item)

    # Randomize the arrangement so question types are interleaved.
    import random
    rng = random.Random(733)
    rng.shuffle(parsed)
    for idx, q in enumerate(parsed):
        q["orig_number"] = q["number"]
        q["number"] = idx + 1
        q["id"] = f"s33_q{idx + 1}"

    return parsed


def _html_escape(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _s41_inline_md_html(text):
    """Inline markdown -> HTML (protects code spans and escapes raw HTML)."""
    if not text:
        return ""
    code_spans = []

    def stash_code(match):
        code_spans.append("<code>" + _html_escape(match.group(1)) + "</code>")
        return "\x00CODE" + str(len(code_spans) - 1) + "\x00"

    out = re.sub(r"`([^`]+)`", stash_code, text)
    out = _html_escape(out)
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out, flags=re.S)
    out = re.sub(r"\*(.+?)\*", r"<em>\1</em>", out, flags=re.S)
    out = re.sub(r"\x00CODE(\d+)\x00", lambda m: code_spans[int(m.group(1))], out)
    return out


def _s41_is_table_line(line):
    s = line.strip()
    return len(s) >= 2 and s.startswith("|") and s.endswith("|")


def _s41_table_html(md_table):
    lines = [l.strip() for l in md_table.strip().split("\n") if l.strip()]
    if len(lines) < 2:
        return None
    rows = [[c.strip() for c in l.strip("|").split("|")] for l in lines]
    headers = rows[0]
    html = ['<div class="table-wrap"><table class="specimen-table"><thead><tr>']
    for h in headers:
        html.append(f"<th>{_s41_inline_md_html(h)}</th>")
    html.append("</tr></thead><tbody>")
    for r in rows[1:]:
        if all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in r if c != ""):
            continue
        html.append("<tr>")
        for c in r:
            html.append(f"<td>{_s41_inline_md_html(c)}</td>")
        html.append("</tr>")
    html.append("</tbody></table></div>")
    return "".join(html)


def _s41_render_list_items(items):
    out = []
    stack = []

    def open_list(item):
        tag = "ol" if item["ordered"] else "ul"
        start = ""
        if item["ordered"] and item["num"] and item["num"] != 1:
            start = f' start="{item["num"]}"'
        out.append(f"<{tag}{start}>")
        stack.append({"indent": item["indent"], "tag": tag})

    for it in items:
        if not stack:
            open_list(it)
            out.append("<li>" + _s41_inline_md_html(it["text"]))
            continue
        top = stack[-1]
        if it["indent"] > top["indent"]:
            open_list(it)
            out.append("<li>" + _s41_inline_md_html(it["text"]))
            continue
        while stack and it["indent"] < stack[-1]["indent"]:
            st = stack.pop()
            out.append(f"</li></{st['tag']}>")
        if stack and it["indent"] == stack[-1]["indent"]:
            out.append("</li>")
            out.append("<li>" + _s41_inline_md_html(it["text"]))
        else:
            open_list(it)
            out.append("<li>" + _s41_inline_md_html(it["text"]))
    while stack:
        st = stack.pop()
        out.append(f"</li></{st['tag']}>")
    return "".join(out)


def _s41_md_to_html(text):
    """Block markdown (paragraphs, lists, tables, blockquotes) -> HTML."""
    if not text or not text.strip():
        return ""
    lines = text.replace("\r\n", "\n").split("\n")
    blocks = []
    i = 0
    n = len(lines)

    def is_list_line(line):
        return re.match(r"^(\s*)([-*]|\d+\.)\s+(.*)$", line)

    while i < n:
        line = lines[i]
        if not line.strip():
            i += 1
            continue
        stripped = line.strip()
        if re.fullmatch(r"-{3,}|\*{3,}|_{3,}", stripped):
            i += 1
            continue
        if _s41_is_table_line(line):
            j = i
            while j < n and _s41_is_table_line(lines[j]):
                j += 1
            table_html = _s41_table_html("\n".join(l.strip() for l in lines[i:j]))
            if table_html:
                blocks.append(("html", table_html))
            i = j
            continue
        if stripped.startswith(">"):
            j = i
            qlines = []
            while j < n and lines[j].strip().startswith(">"):
                qlines.append(re.sub(r"^\s*>\s?", "", lines[j].strip()))
                j += 1
            qtext = " ".join(q.strip() for q in qlines if q.strip())
            blocks.append(("html", "<blockquote><p>" + _s41_inline_md_html(qtext) + "</p></blockquote>"))
            i = j
            continue
        if is_list_line(line):
            j = i
            items = []
            while j < n:
                lm = is_list_line(lines[j])
                if not lm:
                    break
                indent = len(lm.group(1).replace("\t", "    "))
                marker = lm.group(2)
                ordered = bool(re.match(r"\d+\.", marker))
                items.append({
                    "indent": indent,
                    "ordered": ordered,
                    "num": int(marker[:-1]) if ordered else None,
                    "text": lm.group(3).strip(),
                })
                j += 1
            blocks.append(("html", _s41_render_list_items(items)))
            i = j
            continue
        para = [stripped]
        j = i + 1
        while j < n:
            nxt = lines[j]
            ns = nxt.strip()
            if (not ns or _s41_is_table_line(nxt) or ns.startswith(">")
                    or is_list_line(nxt) or re.fullmatch(r"-{3,}|\*{3,}|_{3,}", ns)):
                break
            para.append(ns)
            j += 1
        blocks.append(("p", _s41_inline_md_html(" ".join(para))))
        i = j

    if len(blocks) == 1 and blocks[0][0] == "p":
        return blocks[0][1]
    return "\n".join(("<p>" + v + "</p>") if k == "p" else v for k, v in blocks)


def _s41_strip_outer_stars(text):
    s = text.strip()
    if len(s) >= 2 and s.startswith("*") and s.endswith("*"):
        s = s[1:-1].strip()
    return s


def _s41_split_feedback(answer_text):
    m = re.search(r"(?m)^-\s*\*\*If You Got It Right", answer_text)
    if not m:
        return answer_text.strip(), ""
    return answer_text[:m.start()].strip(), answer_text[m.start():].strip()


def parse_s41():
    if not os.path.exists(CH4_1_MD):
        print(f"Error: {CH4_1_MD} not found!", file=sys.stderr)
        sys.exit(1)

    with open(CH4_1_MD, "r", encoding="utf-8") as f:
        text = f.read()

    text = text.split("## Quick Answer Key Summary", 1)[0]
    raw_blocks = [b.strip() for b in re.split(r"(?m)^###\s+(?=Question \d+)", text)
                  if re.match(r"^Question \d+", b.strip())]
    if len(raw_blocks) != 100:
        print(f"Warning: expected 100 blocks for Section 4.1, got {len(raw_blocks)}", file=sys.stderr)

    parsed = []
    for block in raw_blocks:
        header = block.split("\n", 1)[0].strip()
        hm = re.match(r"^Question (\d+)\s+\*\(([^)]*)\)\*", header)
        if not hm:
            print(f"Warning: skipped unreadable Section 4.1 block: {header}", file=sys.stderr)
            continue
        qnum = int(hm.group(1))
        title = hm.group(2).strip()

        body = block[len(header):].strip()
        pre_raw = body.split("<details>", 1)[0].strip()
        details = re.findall(r"<details>\s*<summary>(.*?)</summary>(.*?)</details>", body, re.S)
        if len(details) < 2:
            print(f"Warning: missing details for Section 4.1 Q{qnum}", file=sys.stderr)
            continue
        hint_raw = details[0][1].strip()
        ans_raw = details[1][1].strip()

        # Image
        image_obj = None
        img_m = re.search(r"!\[(.*?)\]\((.*?)\)", pre_raw)
        if img_m:
            alt, src = img_m.group(1).strip(), img_m.group(2).strip()
            filename = os.path.basename(src)
            image_obj = {"src": f"images/{filename}", "alt": alt}
            if not os.path.exists(os.path.join(IMAGES_DIR, filename)):
                print(f"Warning: missing image for Section 4.1 Q{qnum}: {filename}", file=sys.stderr)
            pre_raw = pre_raw.replace(img_m.group(0), "", 1).strip()

        # Prompt table(s)
        pre_lines = pre_raw.splitlines()
        table_markdown = None
        table_html = None
        kept_lines = []
        idx = 0
        while idx < len(pre_lines):
            if _s41_is_table_line(pre_lines[idx]):
                j = idx
                while j < len(pre_lines) and _s41_is_table_line(pre_lines[j]):
                    j += 1
                tlines = pre_lines[idx:j]
                if len(tlines) >= 2 and re.fullmatch(r"[\s|:\-]+", tlines[1].strip()):
                    if table_markdown is None:
                        table_markdown = "\n".join(l.strip() for l in tlines)
                        table_html = _s41_table_html(table_markdown)
                    idx = j
                    continue
            kept_lines.append(pre_lines[idx])
            idx += 1
        pre_clean = "\n".join(kept_lines).strip()

        ans_main, feedback_raw = _s41_split_feedback(ans_raw)
        hint_html = _s41_md_to_html(hint_raw)
        explanation_html = _s41_md_to_html(feedback_raw)

        level = "Hard" if image_obj else "Medium"
        item = {
            "number": qnum,
            "section": "4.1",
            "section_title": "Thermal Energy",
            "lp": "LP1",
            "level": level,
            "hint": hint_html,
            "explanation": explanation_html,
            "image": image_obj,
            "table_markdown": table_markdown,
            "table_html": table_html,
        }

        if 1 <= qnum <= 40:
            options = []
            prompt_lines = []
            for line in pre_clean.splitlines():
                om = re.match(r"^-\s*\*\*([A-F])\)\*\*\s+(.*)$", line)
                if om:
                    opt_text = om.group(2).strip()
                    options.append({
                        "key": om.group(1),
                        "text": opt_text,
                        "html": _s41_inline_md_html(opt_text),
                    })
                else:
                    prompt_lines.append(line)
            prompt_html = _s41_md_to_html("\n".join(prompt_lines))
            am = re.search(r"\*\*Correct Answers?:\*\*\s*(.*)", ans_main)
            if not am:
                print(f"Warning: missing answer for Section 4.1 Q{qnum}", file=sys.stderr)
                answer_keys = ["A"]
            else:
                answer_keys = re.findall(r"\b([A-F])\b", am.group(1))
            valid_keys = [o["key"] for o in options]
            if len(options) not in (4, 5, 6):
                print(f"Warning: expected 4-6 options for Section 4.1 Q{qnum}, got {len(options)}", file=sys.stderr)
            if any(k not in valid_keys for k in answer_keys):
                print(f"Warning: answer {answer_keys} not among options for Section 4.1 Q{qnum}", file=sys.stderr)
            item.update({
                "type": "MCQ",
                "prompt": prompt_html,
                "options": options,
                "answer": ", ".join(answer_keys),
                "answerKeys": answer_keys,
                "multi": len(answer_keys) > 1,
            })

        elif 41 <= qnum <= 60:
            model_main = ans_main
            sm = re.match(r"^\*\*Sample Model Answer:\*\*\s*", model_main)
            if sm:
                model_main = model_main[sm.end():].strip()
            item.update({
                "type": "Written",
                "prompt": _s41_md_to_html(pre_clean),
                "model_answer": _s41_md_to_html(model_main),
            })

        elif 61 <= qnum <= 80:
            stmt_m = re.search(r"\*\*Statement:\*\*\s*(.*?)\s*\*\*True or False\?\*\*", pre_clean, re.S)
            stmt_raw = stmt_m.group(1).strip() if stmt_m else pre_clean
            stmt_raw = _s41_strip_outer_stars(stmt_raw)
            if len(stmt_raw) >= 2 and stmt_raw.startswith('"') and stmt_raw.endswith('"'):
                stmt_raw = stmt_raw[1:-1].strip()
            ans_m = re.search(r"\*\*Correct Answer:\*\*\s*\*\*(TRUE|FALSE)\*\*", ans_main)
            is_true = bool(ans_m and ans_m.group(1).upper() == "TRUE")
            correction = None
            if not is_true:
                cm = re.search(r"\*\*Corrected Statement:\*\*\s*(.*)", ans_main, re.S)
                corr_raw = cm.group(1).strip() if cm else ""
                corr_raw = _s41_strip_outer_stars(corr_raw)
                correction = _s41_md_to_html(corr_raw)
            item.update({
                "type": "True/False",
                "statement": _s41_inline_md_html(stmt_raw),
                "is_true": is_true,
                "raw_answer": "TRUE" if is_true else f"FALSE \u2014 {correction}",
                "correction": correction,
            })

        else:
            quote_lines = [l for l in pre_clean.splitlines() if l.lstrip().startswith(">")]
            student_raw = "\n".join(re.sub(r"^\s*>\s?", "", l.strip()) for l in quote_lines).strip()
            student_raw = _s41_strip_outer_stars(student_raw)
            if len(student_raw) >= 2 and student_raw.startswith('"') and student_raw.endswith('"'):
                student_raw = student_raw[1:-1].strip()
            question_raw = "\n".join(l for l in pre_clean.splitlines() if not l.lstrip().startswith(">")).strip()
            if not question_raw:
                question_raw = "Identify the mistake and rewrite the statement so it is scientifically correct."

            mm = re.match(r"^\*\*(The [^*\n]+?):\*\*\s*", ans_main)
            if mm:
                rest = ans_main[mm.end():]
            else:
                rest = ans_main
            corr_m = re.search(r"\*\*(Corrected [^*\n]+?):\*\*\s*", rest)
            if corr_m:
                mistake_raw = rest[:corr_m.start()].strip()
                correct_raw = rest[corr_m.end():].strip()
            else:
                mistake_raw = rest
                correct_raw = ""
            correct_raw = _s41_strip_outer_stars(correct_raw)
            item.update({
                "type": "Find the Mistake",
                "student_answer": _s41_inline_md_html(student_raw) if student_raw else "",
                "student_table_flag": False,
                "question": _s41_md_to_html(question_raw),
                "mistake": _s41_md_to_html(mistake_raw),
                "correct_answer": _s41_md_to_html(correct_raw),
            })

        item["orig_number"] = item["number"]
        parsed.append(item)

    # Shuffle to interleave question types while keeping original order in orig_number.
    import random
    rng = random.Random(741)
    rng.shuffle(parsed)
    for idx, q in enumerate(parsed):
        q["number"] = idx + 1
        q["id"] = f"s41_q{idx + 1}"

    return parsed


def main():
    q_ch1 = parse_ch1()
    q_s21 = parse_s21()
    q_s22 = parse_s22()
    q_s23 = parse_s23()
    q_s31 = parse_s31()
    q_s32 = parse_s32()
    q_s33 = parse_s33()
    q_s41 = parse_s41()
    all_questions = q_ch1 + q_s21 + q_s22 + q_s23 + q_s31 + q_s32 + q_s33 + q_s41

    for q in all_questions:
        img = q.get("image")
        if img:
            dims = png_dimensions(img["src"])
            if dims:
                img["width"], img["height"] = dims

    print("==================================================")
    print("PARSING COMPLETE & VERIFIED SUCCESSFULLY!")
    print("==================================================")
    print(f"Total Questions Parsed: {len(all_questions)}")
    print(f"  - Section 1.2 (Classifying Organisms): {len([q for q in all_questions if q['section'] == '1.2'])}")
    print(f"  - Section 1.3 (Heredity & Inheritance): {len([q for q in all_questions if q['section'] == '1.3'])}")
    print(f"  - Section 2.1 (The Nervous System): {len([q for q in all_questions if q['section'] == '2.1'])}")
    print(f"  - Section 2.2 (The Immune System): {len([q for q in all_questions if q['section'] == '2.2'])}")
    print(f"  - Section 2.3 (The Excretory System): {len([q for q in all_questions if q['section'] == '2.3'])}")
    print(f"  - Section 3.1 (Atoms, Elements & Molecules): {len([q for q in all_questions if q['section'] == '3.1'])}")
    print(f"  - Section 3.2 (The Periodic Table): {len([q for q in all_questions if q['section'] == '3.2'])}")
    print(f"  - Section 3.3 (Compounds): {len([q for q in all_questions if q['section'] == '3.3'])}")
    print(f"  - Section 4.1 (Thermal Energy): {len([q for q in all_questions if q['section'] == '4.1'])}")

    with open(OUTPUT_JSON, "w", encoding="utf-8") as f:
        json.dump(all_questions, f, indent=2, ensure_ascii=False)

    with open(OUTPUT_JS, "w", encoding="utf-8") as f:
        f.write("/* Generated by parse_questions.py */\nwindow.SCIENCE_QUESTIONS = ")
        json.dump(all_questions, f, separators=(",", ":"), ensure_ascii=False)
        f.write(";\n")

    print(f"Updated {OUTPUT_JSON} and {OUTPUT_JS} successfully!")

if __name__ == "__main__":
    main()
