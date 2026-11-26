
import traceback
import time
import re
from io import BytesIO
from typing import Annotated

import cv2
import numpy as np
import pandas as pd

from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.openapi.utils import get_openapi
from starlette.concurrency import run_in_threadpool

from core.utils import (
    check_image_quality,
    fix_ocr_class_name,
    remove_stamps_signatures,
)

from core.ai_engine import (
    load_models,
    extract_student_info,
    count_valid_subjects,
    check_garbage_table,
    clean_and_fix_table,
    clean_scores,
    validate_ocr_results,
)


# =========================================================
# FASTAPI
# =========================================================

app = FastAPI(
    title="SOTA OCR Học Bạ API",
    
)
openapi_version="3.0.3",
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =========================================================
# SỬA SCHEMA SWAGGER CHO TRƯỜNG UPLOAD NHIỀU FILE
# =========================================================

def custom_openapi():
    if app.openapi_schema:
        return app.openapi_schema

    schema = get_openapi(
        title=app.title,
        version="1.0.0",
        openapi_version="3.0.3",
        routes=app.routes,
    )

    # Chuyển schema file dạng contentMediaType sang binary
    # để Swagger UI nhận diện đúng trường chọn file.
    for model_schema in schema.get("components", {}).get(
        "schemas", {}
    ).values():
        properties = model_schema.get("properties", {})

        for prop in properties.values():
            if prop.get("type") != "array":
                continue

            items = prop.get("items", {})

            if items.get("contentMediaType") == "application/octet-stream":
                items.pop("contentMediaType", None)
                items["type"] = "string"
                items["format"] = "binary"

    app.openapi_schema = schema
    return app.openapi_schema


app.openapi = custom_openapi


# =========================================================
# LOAD AI MODELS
# =========================================================

print("[INFO] Đang tải các mô hình AI...", flush=True)

yolo_model, table_engine, forced_engine, text_engine, vietocr_engine = (
    load_models()
)

print("[INFO] Tải mô hình hoàn tất!", flush=True)


# =========================================================
# FRONTEND
# =========================================================

@app.get("/")
async def serve_index():
    return FileResponse("index.html")
@app.get("/js/common.js")
async def serve_common_js():
    return FileResponse(
        "js/common.js",
        media_type="application/javascript"
    )
@app.get("/result")
async def serve_result():
    return FileResponse("pages/result.html")
@app.get("/history")
async def serve_history():
    return FileResponse("pages/history.html")


@app.get("/js/history.js")
async def serve_history_js():
    return FileResponse("js/history.js")


@app.get("/config.js")
async def serve_config():
    return FileResponse("config.js")


# =========================================================
# HÀM OCR CHÍNH - GIỮ NGUYÊN LOGIC HIỆN TẠI
# =========================================================

def process_image(contents: bytes):
    start_time = time.perf_counter()

    def debug(message):
        elapsed = time.perf_counter() - start_time
        print(
            f"[DEBUG +{elapsed:.2f}s] {message}",
            flush=True,
        )

    try:
        # 1. Đọc ảnh
        debug("Bắt đầu giải mã ảnh")

        nparr = np.frombuffer(contents, np.uint8)
        debug(f"Dung lượng ảnh nhận được: {len(contents)} bytes")
        debug(f"Chữ ký file ảnh: {contents[:16].hex()}")

        img_cv_bgr = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if img_cv_bgr is not None:
            debug (
            f"Kích thước ảnh sau giải mã: "
            f"{img_cv_bgr.shape[1]}x{img_cv_bgr.shape[0]}"
            )

        if img_cv_bgr is None:
            return {
                "success": False,
                "message": "File ảnh không hợp lệ.",
            }

        debug(
            f"Giải mã ảnh thành công: "
            f"{img_cv_bgr.shape[1]}x{img_cv_bgr.shape[0]}"
        )

        # 2. Kiểm tra chất lượng
        debug("Bắt đầu kiểm tra chất lượng ảnh")

        is_blurry, blur_score, is_skewed, skew_angle = (
            check_image_quality(img_cv_bgr)
        )

        debug(
            f"Kiểm tra chất lượng xong: "
            f"blur={is_blurry}, skew={is_skewed}"
        )

        if is_blurry or is_skewed:
            debug(
            f"Cảnh báo chất lượng ảnh: "
            f"blur_score={blur_score:.2f}, "
            f"skew_angle={skew_angle:.2f}"
            )

        # 3. YOLO
        debug("Bắt đầu chạy YOLO")

        results = yolo_model(img_cv_bgr)
        boxes = results[0].boxes

        debug(f"YOLO hoàn tất, phát hiện {len(boxes)} vùng")

        if len(boxes) == 0:
            return {
                "success": False,
                "message": (
                    "Không tìm thấy bảng điểm hoặc thông tin trong ảnh."
                ),
            }

        info_boxes = [
            b for b in boxes
            if yolo_model.names[int(b.cls[0])] == "thong_tin"
        ]

        table_boxes = [
            b for b in boxes
            if yolo_model.names[int(b.cls[0])] == "bang_diem"
        ]

        debug(
            f"Số vùng thông tin: {len(info_boxes)}, "
            f"số vùng bảng điểm: {len(table_boxes)}"
        )

        student_info = {
            "ho_ten": "",
            "lop": "",
            "nam_hoc": "",
            "ban": "",
        }

        # 4. Trích xuất thông tin học sinh
        if info_boxes:
            debug("Bắt đầu trích xuất thông tin học sinh")

            best_info_box = sorted(
                info_boxes,
                key=lambda b: b.xyxy[0][1],
            )[0]

            x1, y1, x2, y2 = map(
                int, best_info_box.xyxy[0]
            )

            cropped_info_bgr = img_cv_bgr[y1:y2, x1:x2]

            if cropped_info_bgr.size > 0:
                debug("Bắt đầu extract_student_info")

                ext_info = extract_student_info(
                    cropped_info_bgr,
                    text_engine,
                    vietocr_engine,
                )

                debug("extract_student_info hoàn tất")

                student_info = {
                    "ho_ten": ext_info.get("ho_ten", ""),
                    "lop": fix_ocr_class_name(
                        ext_info.get("lop", "")
                    ),
                    "nam_hoc": ext_info.get("nam_hoc", ""),
                    "ban": ext_info.get("ban", ""),
                }
            else:
                debug("Cảnh báo: vùng thông tin học sinh rỗng")
        else:
            debug("Không tìm thấy vùng thông tin học sinh")

        # 5. Trích xuất bảng điểm
        table_data = []
        warnings = []

        if table_boxes:
            debug("Bắt đầu xử lý bảng điểm")

            best_box = max(
                table_boxes,
                key=lambda b: (
                    (b.xyxy[0][2] - b.xyxy[0][0])
                    * (b.xyxy[0][3] - b.xyxy[0][1])
                ),
            )

            x1, y1, x2, y2 = map(
                int, best_box.xyxy[0]
            )

            debug(
                f"YOLO chọn bảng điểm: "
                f"x1={x1}, y1={y1}, x2={x2}, y2={y2}"
            )


            cropped_table_bgr = img_cv_bgr[y1:y2, x1:x2]

            debug(
                f"Kích thước crop bảng điểm: "
                f"{cropped_table_bgr.shape[1]}x{cropped_table_bgr.shape[0]}"
            )

            if cropped_table_bgr.size == 0:
                return {
                    "success": False,
                    "message": "Không cắt được vùng bảng điểm từ ảnh.",
                }

            # debug("Bắt đầu loại bỏ dấu và chữ ký")

            # cleaned_bgr = remove_stamps_signatures(
            #     cropped_table_bgr
            # )
            # Lưu ảnh bảng điểm trước khi xử lý
            cv2.imwrite("/tmp/eduscan_before.jpg", cropped_table_bgr)

            debug("Bắt đầu loại bỏ dấu và chữ ký")
            cleaned_bgr = remove_stamps_signatures(
                cropped_table_bgr
            )

            # Lưu ảnh bảng điểm sau khi xử lý
            cv2.imwrite("/tmp/eduscan_after.jpg", cleaned_bgr)

            debug(
                f"DEBUG crop sau khi làm sạch: "
                f"{cleaned_bgr.shape[1]}x{cleaned_bgr.shape[0]}"
            )

            cv2.imwrite("/tmp/eduscan_table_crop.jpg", cleaned_bgr)
            h_crop, w_crop = cleaned_bgr.shape[:2]

            pad_h = max(int(h_crop * 0.05), 15)
            pad_w = max(int(w_crop * 0.05), 15)

            padded_bgr = cv2.copyMakeBorder(
                cleaned_bgr,
                top=pad_h,
                bottom=pad_h,
                left=pad_w,
                right=pad_w,
                borderType=cv2.BORDER_CONSTANT,
                value=[255, 255, 255],
            )

            # OCR bảng điểm
            # def run_ocr(target_img):
            #     debug("Bắt đầu table_engine")

            #     res = table_engine(target_img)

            #     debug("table_engine trả kết quả")

            #     for region in res:
            #         if (
            #             region.get("type", "").lower() == "table"
            #             and "res" in region
            #             and "html" in region["res"]
            #         ):
            #             return True, region["res"]["html"]

            #     debug("Chuyển sang forced_engine")

            #     forced_res = forced_engine(target_img)

            #     debug("forced_engine trả kết quả")

            #     for region in forced_res:
            #         if (
            #             "res" in region
            #             and "html" in region["res"]
            #         ):
            #             return True, region["res"]["html"]

            #     return False, ""

            def is_suspicious_ocr_table(df):
                if df is None or df.empty or df.shape[1] < 3:
                    return True

                subject_col = df.iloc[:, 0].astype(str).str.strip()

                # Đếm các dòng có điểm nhưng không có tên môn.
                missing_subject_scores = 0

                for i in range(len(df)):
                    subject = subject_col.iloc[i]

                    has_scores = any(
                        re.search(
                            r'\d+(?:[.,]\d+)?|[ĐDcCmM]',
                            str(df.iloc[i, c]),
                            re.IGNORECASE
                        )
                        for c in range(1, len(df.columns))
                    )

                    if not subject or subject.lower() in {"nan", "none"}:
                        if has_scores:
                            missing_subject_scores += 1

                return missing_subject_scores >= 1

            
            
            def run_ocr(target_img):
                debug("Bắt đầu forced_engine")

                forced_res = forced_engine(target_img)

                debug("forced_engine trả kết quả")

                # Ưu tiên forced_engine nếu đã tìm thấy bảng.
                for region in forced_res:
                    if (
                        isinstance(region, dict)
                        and "res" in region
                        and "html" in region["res"]
                        and region["res"]["html"]
                    ):
                        forced_html = region["res"]["html"]
                        debug("forced_engine tìm thấy bảng, sử dụng trực tiếp")
                        return True, forced_html

                # Chỉ chạy table_engine khi forced_engine không tìm thấy bảng.
                debug("forced_engine không tìm thấy bảng, chuyển sang table_engine")

                table_res = table_engine(target_img)

                debug("table_engine trả kết quả")

                for region in table_res:
                    if (
                        isinstance(region, dict)
                        and region.get("type", "").lower() == "table"
                        and "res" in region
                        and "html" in region["res"]
                        and region["res"]["html"]
                    ):
                        debug("table_engine tìm thấy bảng")
                        return True, region["res"]["html"]

                debug("Không tìm thấy bảng điểm")
                return False, ""


#########
            table_found, html_code = run_ocr(padded_bgr)

            debug(f"Kết quả OCR bảng điểm: {table_found}")

            if table_found and html_code:
                debug("Bắt đầu chuyển HTML thành DataFrame")

                df_raw = pd.read_html(
                    BytesIO(html_code.encode("utf-8"))
                )[0]
                debug(f"Kích thước DataFrame OCR: {df_raw.shape}")
                debug(f"Các cột OCR: {df_raw.columns.tolist()}")
                debug(f"5 dòng đầu OCR:\n{df_raw.head().to_string()}")
                debug("Chuyển DataFrame hoàn tất")

                if count_valid_subjects(df_raw) < 3:
                    debug(
                        "Bảng điểm ít môn hợp lệ, "
                        "thử xoay ảnh 180 độ"
                    )

                    rotated_bgr = cv2.rotate(
                        padded_bgr,
                        cv2.ROTATE_180,
                    )

                    t_found_rot, html_rot = run_ocr(rotated_bgr)

                    if t_found_rot and html_rot:
                        df_rot = pd.read_html(
                            BytesIO(html_rot.encode("utf-8"))
                        )[0]

                        if count_valid_subjects(df_rot) >= 3:
                            df_raw = df_rot

                debug("Bắt đầu làm sạch bảng điểm")

                df_cleaned = clean_scores(
                    clean_and_fix_table(df_raw)
                )
                print("\n=== BẢNG ĐIỂM SAU KHI LÀM SẠCH ===")
                print(df_cleaned.to_string(index=False))
                debug("Làm sạch bảng điểm hoàn tất")

                is_garbage, reason = check_garbage_table(
                    df_cleaned
                )

                if is_garbage:
                    return {
                        "success": False,
                        "message": (
                            "Bảng điểm bị mờ hoặc không thể "
                            f"căn chỉnh cột ({reason})."
                        ),
                    }

                # 6. Kiểm tra kết quả OCR
                debug("Bắt đầu kiểm tra kết quả OCR")

                ocr_warnings = validate_ocr_results(
                    student_info,
                    df_cleaned,
                )

                warnings.extend(ocr_warnings)

                debug("Kiểm tra kết quả OCR hoàn tất")

                # 7. Đối chiếu điểm từng môn và hàng tổng kết
                def parse_score(value):
                    text_value = (
                        str(value).strip().replace(",", ".")
                    )

                    if not re.fullmatch(
                        r"\d{1,2}(?:\.\d{1,2})?",
                        text_value,
                    ):
                        return None

                    try:
                        number = float(text_value)
                    except ValueError:
                        return None

                    return number if 0 <= number <= 10 else None

                if df_cleaned.shape[1] >= 4:
                    summary_rows = []

                    for idx, row in df_cleaned.iterrows():
                        subj = str(row.iloc[0]).strip()
                        subj_lower = subj.lower()

                        if (
                            "đtb" in subj_lower
                            or "trung bình" in subj_lower
                        ):
                            summary_rows.append(idx)
                            continue

                        if not subj or subj.lower() == "nan":
                            continue

                        hk1 = parse_score(row.iloc[1])
                        hk2 = parse_score(row.iloc[2])
                        tbm = parse_score(row.iloc[3])

                        if (
                            hk1 is not None
                            and hk2 is not None
                            and tbm is not None
                        ):
                            calc_tbm = round(
                                (hk1 + 2 * hk2) / 3,
                                1,
                            )

                            if abs(calc_tbm - tbm) > 0.1:
                                warnings.append(
                                    f"🧮 **Sai lệch tính toán**: "
                                    f"Môn {subj} AI đọc ĐTB là {tbm}, "
                                    f"nhưng công thức "
                                    f"(HK I + 2 × HK II) / 3 "
                                    f"cho kết quả {calc_tbm}. "
                                    f"Vui lòng kiểm tra ảnh gốc."
                                )

                    # Kiểm tra tham khảo hàng ĐTB tổng kết
                    for summary_idx in summary_rows:
                        summary_row = df_cleaned.loc[summary_idx]

                        for col_idx in range(1, 4):
                            summary_value = parse_score(
                                summary_row.iloc[col_idx]
                            )

                            if summary_value is None:
                                continue

                            subject_values = []

                            for row_idx, row in df_cleaned.iterrows():
                                if row_idx == summary_idx:
                                    continue

                                subject_name = (
                                    str(row.iloc[0]).strip().lower()
                                )

                                if (
                                    not subject_name
                                    or subject_name == "nan"
                                    or "đtb" in subject_name
                                    or "trung bình" in subject_name
                                ):
                                    continue

                                value = parse_score(row.iloc[col_idx])

                                if value is not None:
                                    subject_values.append(value)

                            if len(subject_values) < 5:
                                continue

                            approximate_mean = round(
                                sum(subject_values)
                                / len(subject_values),
                                1,
                            )

                            if abs(
                                summary_value - approximate_mean
                            ) > 0.7:
                                column_name = str(
                                    df_cleaned.columns[col_idx]
                                )

                                warnings.append(
                                    f"📊 **Cần kiểm tra ĐTB tổng kết**: "
                                    f"Hàng {str(summary_row.iloc[0]).strip()}, "
                                    f"cột {column_name}, OCR đọc "
                                    f"{summary_value}; trung bình tham khảo "
                                    f"các ô số nhận diện được là "
                                    f"{approximate_mean}. Đây không phải "
                                    f"kết luận điểm sai; hãy đối chiếu "
                                    f"ảnh gốc và quy tắc tính điểm áp dụng."
                                )

                # 8. Chuyển bảng điểm thành JSON
                headers = [
                    str(c) for c in df_cleaned.columns
                ]

                rows = df_cleaned.fillna("").values.tolist()

                table_data = {
                    "headers": headers,
                    "rows": rows,
                }

            else:
                debug("Không nhận diện được HTML bảng điểm")

                warnings.append(
                    "AI không trích xuất được bảng điểm từ ảnh."
                )
        else:
            debug("Không tìm thấy vùng bảng điểm")

        debug("Chuẩn bị trả JSON về frontend")

        return {
            "success": True,
            "student_info": student_info,
            "table_data": table_data,
            "warnings": warnings,
        }

    except Exception as e:
        print(
            "[ERROR] Lỗi trong process_image:",
            flush=True,
        )
        traceback.print_exc()

        return {
            "success": False,
            "message": f"Lỗi máy chủ: {str(e)}",
        }


# =========================================================
# API XỬ LÝ MỘT HỌC BẠ - GIỮ NGUYÊN
# =========================================================

@app.post("/api/process")
async def process_student_record(
    file: UploadFile = File(...),
):
    try:
        print(
            f"[INFO] Nhận request xử lý file: {file.filename}",
            flush=True,
        )

        contents = await file.read()

        if not contents:
            return {
                "success": False,
                "message": "File tải lên đang trống.",
            }

        print(
            f"[INFO] Đã nhận file ({len(contents)} bytes). "
            "Chuyển sang worker thread.",
            flush=True,
        )

        result = await run_in_threadpool(
            process_image,
            contents,
        )

        print(
            "[INFO] Đã hoàn tất request xử lý ảnh.",
            flush=True,
        )

        return result

    except Exception as e:
        print("[ERROR] Lỗi tại API endpoint:", flush=True)
        traceback.print_exc()

        return {
            "success": False,
            "message": f"Lỗi máy chủ: {str(e)}",
        }

    finally:
        await file.close()


# =========================================================
# API XỬ LÝ NHIỀU HỌC BẠ
# =========================================================

@app.post("/api/process-batch")
async def process_student_records(
    files: Annotated[
        list[UploadFile],
        File(description="Chọn nhiều ảnh học bạ"),
    ],
):
    results = []

    try:
        total = len(files)

        if total == 0:
            return {
                "success": False,
                "message": "Vui lòng chọn ít nhất một ảnh.",
            }

        print(
            f"[INFO] Nhận {total} ảnh cần xử lý hàng loạt.",
            flush=True,
        )

        # Xử lý tuần tự, mỗi ảnh tương ứng một học sinh.
        for index, file in enumerate(files, start=1):
            filename = file.filename or f"anh_{index}"

            print(
                f"[INFO] Đang xử lý ảnh {index}/{total}: "
                f"{filename}",
                flush=True,
            )

            try:
                contents = await file.read()

                if not contents:
                    result = {
                        "success": False,
                        "message": "File tải lên đang trống.",
                    }
                else:
                    result = await run_in_threadpool(
                        process_image,
                        contents,
                    )

                results.append({
                    "filename": filename,
                    "success": bool(
                        result.get("success", False)
                    ),
                    "result": result,
                })

            except Exception as e:
                print(
                    f"[ERROR] Không xử lý được {filename}: {e}",
                    flush=True,
                )
                traceback.print_exc()

                results.append({
                    "filename": filename,
                    "success": False,
                    "result": {
                        "success": False,
                        "message": (
                            f"Lỗi khi xử lý ảnh: {str(e)}"
                        ),
                    },
                })

            finally:
                await file.close()

        success_count = sum(
            1 for item in results if item["success"]
        )

        return {
            "success": True,
            "total": total,
            "success_count": success_count,
            "failed_count": total - success_count,
            "results": results,
        }

    except Exception as e:
        print(
            "[ERROR] Lỗi API xử lý hàng loạt:",
            flush=True,
        )
        traceback.print_exc()

        return {
            "success": False,
            "message": f"Lỗi máy chủ: {str(e)}",
            "results": results,
        }

    finally:
        for file in files:
            if not file.file.closed:
                await file.close()


