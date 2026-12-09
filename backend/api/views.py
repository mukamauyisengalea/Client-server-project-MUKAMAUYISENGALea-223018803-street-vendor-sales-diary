from datetime import date, datetime, timedelta
import json
import os
import socket
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from django.conf import settings
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt


def _get_supabase_config():
    url = getattr(settings, "SUPABASE_URL", "") or os.environ.get("SUPABASE_URL", "")
    key = getattr(settings, "SUPABASE_KEY", "") or os.environ.get("SUPABASE_KEY", "")
    return url.rstrip("/"), key


def _extract_bearer_token(request):
    auth_header = (request.META.get("HTTP_AUTHORIZATION") or "").strip()
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            return token
    alt_token = (request.META.get("HTTP_X_SUPABASE_TOKEN") or "").strip()
    return alt_token or None


def _get_authenticated_vendor(request):
    """Verify user's Supabase JWT via /auth/v1/user and return (vendor_id, token, error_response)."""
    token = _extract_bearer_token(request)
    if not token:
        return None, None, JsonResponse(
            {"status": "error", "message": "Authentication required: missing Bearer token."},
            status=401,
        )

    supabase_url, supabase_key = _get_supabase_config()
    if not supabase_url or not supabase_key:
        return None, None, JsonResponse(
            {"status": "error", "message": "SUPABASE_URL or SUPABASE_KEY is not configured on the server."},
            status=500,
        )

    endpoint = f"{supabase_url}/auth/v1/user"
    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {token}",
    }
    req = Request(endpoint, headers=headers, method="GET")

    try:
        with urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            user_data = json.loads(raw) if raw else {}
            vendor_id = user_data.get("id")
            if not vendor_id:
                return None, None, JsonResponse(
                    {"status": "error", "message": "Invalid user session from token."},
                    status=401,
                )
            return str(vendor_id), token, None
    except HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            err_data = json.loads(raw)
        except Exception:
            err_data = {"message": raw or "Invalid or expired token."}
        return None, None, JsonResponse(
            {"status": "error", "message": err_data},
            status=401,
        )
    except (TimeoutError, socket.timeout) as err:
        return None, None, JsonResponse(
            {"status": "error", "message": f"Auth verification timed out: {err}"},
            status=504,
        )
    except URLError as err:
        return None, None, JsonResponse(
            {"status": "error", "message": f"Auth connection error: {err.reason}"},
            status=502,
        )


def _supabase_request(table, method="GET", query_params=None, payload=None, user_token=None):
    """Helper to call Supabase PostgREST API using user's JWT when available."""
    supabase_url, supabase_key = _get_supabase_config()
    if not supabase_url or not supabase_key:
        return 500, {"message": "SUPABASE_URL or SUPABASE_KEY is not configured on the server."}

    endpoint = f"{supabase_url}/rest/v1/{table}"
    if query_params:
        endpoint = f"{endpoint}?{urlencode(query_params)}"

    bearer_token = user_token or supabase_key
    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {bearer_token}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }

    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = Request(endpoint, data=body, headers=headers, method=method)

    try:
        with urlopen(req, timeout=25) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw) if raw else []
            return resp.status, data
    except HTTPError as err:
        raw = err.read().decode("utf-8")
        try:
            err_data = json.loads(raw)
        except Exception:
            err_data = {"message": raw or str(err)}
        return err.code, err_data
    except (TimeoutError, socket.timeout) as err:
        return 504, {"message": f"Supabase request timed out: {err}"}
    except URLError as err:
        if isinstance(err.reason, (TimeoutError, socket.timeout)):
            return 504, {"message": f"Supabase request timed out: {err.reason}"}
        return 502, {"message": f"Upstream connection error: {err.reason}"}


def _parse_json_body(request):
    if not request.body:
        return None, "Request body cannot be empty."
    try:
        data = json.loads(request.body.decode("utf-8"))
        if not isinstance(data, dict):
            return None, "Request body must be a JSON object."
        return data, None
    except json.JSONDecodeError:
        return None, "Invalid JSON format."


def _parse_positive_number(value, field_name, allow_zero=False):
    if value is None or isinstance(value, bool) or str(value).strip() == "":
        return None, f"'{field_name}' is required."
    try:
        num = float(value)
    except (ValueError, TypeError):
        return None, f"Invalid input for '{field_name}': expected a number, got '{value}'."

    if allow_zero and num < 0:
        return None, f"'{field_name}' must be 0 or greater."
    if not allow_zero and num <= 0:
        return None, f"'{field_name}' must be greater than 0."

    return int(num) if num.is_integer() else num, None


def _parse_date_str(value, field_name):
    if not value or not isinstance(value, str):
        return None, f"'{field_name}' is required in YYYY-MM-DD format."
    try:
        datetime.strptime(value.strip(), "%Y-%m-%d")
        return value.strip(), None
    except ValueError:
        return None, f"Invalid date format for '{field_name}'. Expected YYYY-MM-DD."


def _apply_sorting_and_pagination(items, request, default_sort, allowed_sort_fields):
    sort_by = request.GET.get("sort_by", default_sort)
    if sort_by not in allowed_sort_fields:
        return None, None, f"Invalid sort_by '{sort_by}'. Allowed: {', '.join(sorted(allowed_sort_fields))}."

    order = request.GET.get("order", "desc").lower()
    if order not in ("asc", "desc"):
        return None, None, "Invalid order parameter. Use 'asc' or 'desc'."

    reverse = order == "desc"
    sorted_items = sorted(items, key=lambda x: (x.get(sort_by) is None, x.get(sort_by)), reverse=reverse)

    total_count = len(sorted_items)
    page_param = request.GET.get("page")
    limit_param = request.GET.get("limit")
    offset_param = request.GET.get("offset")

    if page_param is None and limit_param is None and offset_param is None:
        meta = {
            "total": total_count,
            "page": 1,
            "limit": total_count,
            "total_pages": 1,
            "sort_by": sort_by,
            "order": order,
        }
        return sorted_items, meta, None

    try:
        limit = int(limit_param) if limit_param is not None else 10
        if limit <= 0:
            raise ValueError
    except ValueError:
        return None, None, "'limit' must be a positive integer."

    if offset_param is not None:
        try:
            offset = int(offset_param)
            if offset < 0:
                raise ValueError
        except ValueError:
            return None, None, "'offset' must be a non-negative integer."
        page = (offset // limit) + 1
    else:
        try:
            page = int(page_param) if page_param is not None else 1
            if page <= 0:
                raise ValueError
        except ValueError:
            return None, None, "'page' must be a positive integer."
        offset = (page - 1) * limit

    paginated = sorted_items[offset : offset + limit]
    total_pages = max(1, (total_count + limit - 1) // limit)
    meta = {
        "total": total_count,
        "page": page,
        "limit": limit,
        "offset": offset,
        "total_pages": total_pages,
        "sort_by": sort_by,
        "order": order,
    }
    return paginated, meta, None


def _row_sale_total(row):
    if row.get("total_amount") is not None:
        try:
            return float(row.get("total_amount"))
        except (ValueError, TypeError):
            pass
    qty = float(row.get("quantity") if row.get("quantity") is not None else (row.get("qty") or 0))
    price = float(row.get("unit_price") if row.get("unit_price") is not None else (row.get("price") or 0))
    return qty * price


def _compute_server_profit(vendor_id, user_token):
    """Enforce server-side profit rule for a single vendor: profit = total_sales - total_expenses."""
    params = {"select": "*", "vendor_id": f"eq.{vendor_id}"}

    sales_status, sales_data = _supabase_request("sales", method="GET", query_params=params, user_token=user_token)
    if sales_status >= 400:
        return None, (sales_status, sales_data)

    exp_status, exp_data = _supabase_request("expenses", method="GET", query_params=params, user_token=user_token)
    if exp_status >= 400:
        return None, (exp_status, exp_data)

    total_sales = sum(_row_sale_total(row) for row in sales_data)
    total_expenses = sum(float(row.get("amount") or 0) for row in exp_data)
    profit = total_sales - total_expenses

    return {
        "total_sales": round(total_sales, 2),
        "total_expenses": round(total_expenses, 2),
        "profit": round(profit, 2),
    }, None


@csrf_exempt
def sales_list(request):
    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    if request.method == "GET":
        params = {"select": "*", "vendor_id": f"eq.{vendor_id}"}
        status_code, data = _supabase_request("sales", method="GET", query_params=params, user_token=user_token)
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)

        items, meta, err_msg = _apply_sorting_and_pagination(
            data,
            request,
            default_sort="sale_date",
            allowed_sort_fields={"sale_date", "item_name", "quantity", "unit_price", "total_amount", "created_at"},
        )
        if err_msg:
            return JsonResponse({"status": "error", "message": err_msg}, status=400)

        financials, fin_err = _compute_server_profit(vendor_id=vendor_id, user_token=user_token)
        if fin_err:
            return JsonResponse({"status": "error", "message": fin_err[1]}, status=fin_err[0])

        return JsonResponse({
            "status": "success",
            "data": items,
            "pagination": meta,
            "summary": financials,
        }, status=200)

    if request.method == "POST":
        body, err = _parse_json_body(request)
        if err:
            return JsonResponse({"status": "error", "message": err}, status=400)

        item_name = str(body.get("item_name") or body.get("item") or "").strip()
        if not item_name:
            return JsonResponse({"status": "error", "message": "'item_name' is required."}, status=400)

        raw_qty = body.get("quantity") if "quantity" in body else body.get("qty")
        quantity, qty_err = _parse_positive_number(raw_qty, "quantity", allow_zero=False)
        if qty_err:
            return JsonResponse({"status": "error", "message": qty_err}, status=400)

        raw_price = body.get("unit_price") if "unit_price" in body else body.get("price")
        unit_price, price_err = _parse_positive_number(raw_price, "unit_price", allow_zero=False)
        if price_err:
            return JsonResponse({"status": "error", "message": price_err}, status=400)

        sale_date, date_err = _parse_date_str(body.get("sale_date") or date.today().isoformat(), "sale_date")
        if date_err:
            return JsonResponse({"status": "error", "message": date_err}, status=400)

        qty_int = int(quantity)
        total_amount = round(qty_int * float(unit_price), 2)
        if float(total_amount).is_integer():
            total_amount = int(total_amount)

        record = {
            "user_id": vendor_id,
            "vendor_id": vendor_id,
            "item_name": item_name,
            "quantity": qty_int,
            "unit_price": unit_price,
            "total_amount": total_amount,
            "sale_date": sale_date,
        }

        status_code, data = _supabase_request("sales", method="POST", payload=record, user_token=user_token)
        if status_code >= 400:
            bad_input_codes = {"22P02", "23502", "23503", "23505"}
            err_code = data.get("code") if isinstance(data, dict) else None
            http_status = 400 if err_code in bad_input_codes else status_code
            return JsonResponse({"status": "error", "message": data}, status=http_status)

        created = data[0] if isinstance(data, list) and data else data
        return JsonResponse({"status": "success", "data": created}, status=201)

    return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)


@csrf_exempt
def sales_detail(request, sale_id):
    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    query = {"id": f"eq.{sale_id}", "vendor_id": f"eq.{vendor_id}", "select": "*"}

    if request.method == "GET":
        status_code, data = _supabase_request("sales", method="GET", query_params=query, user_token=user_token)
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Sale with id '{sale_id}' not found."}, status=404)
        return JsonResponse({"status": "success", "data": data[0]}, status=200)

    if request.method in ("PUT", "PATCH"):
        body, err = _parse_json_body(request)
        if err:
            return JsonResponse({"status": "error", "message": err}, status=400)

        check_status, existing = _supabase_request("sales", method="GET", query_params=query, user_token=user_token)
        if check_status >= 400:
            err_code = existing.get("code") if isinstance(existing, dict) else None
            return JsonResponse({"status": "error", "message": existing}, status=404 if err_code == "22P02" else check_status)
        if not existing:
            return JsonResponse({"status": "error", "message": f"Sale with id '{sale_id}' not found."}, status=404)

        current_row = existing[0]
        updates = {}

        if "item_name" in body or "item" in body:
            item_name = str(body.get("item_name") or body.get("item") or "").strip()
            if not item_name:
                return JsonResponse({"status": "error", "message": "'item_name' cannot be empty."}, status=400)
            updates["item_name"] = item_name

        qty_changed = False
        new_qty = int(current_row.get("quantity") or 0)
        if "quantity" in body or "qty" in body:
            raw_qty = body.get("quantity") if "quantity" in body else body.get("qty")
            quantity, qty_err = _parse_positive_number(raw_qty, "quantity", allow_zero=False)
            if qty_err:
                return JsonResponse({"status": "error", "message": qty_err}, status=400)
            new_qty = int(quantity)
            updates["quantity"] = new_qty
            qty_changed = True

        price_changed = False
        new_price = float(current_row.get("unit_price") or 0)
        if "unit_price" in body or "price" in body:
            raw_price = body.get("unit_price") if "unit_price" in body else body.get("price")
            unit_price, price_err = _parse_positive_number(raw_price, "unit_price", allow_zero=False)
            if price_err:
                return JsonResponse({"status": "error", "message": price_err}, status=400)
            new_price = unit_price
            updates["unit_price"] = new_price
            price_changed = True

        if qty_changed or price_changed:
            calc_total = round(new_qty * float(new_price), 2)
            updates["total_amount"] = int(calc_total) if float(calc_total).is_integer() else calc_total

        if "sale_date" in body:
            sale_date, date_err = _parse_date_str(body.get("sale_date"), "sale_date")
            if date_err:
                return JsonResponse({"status": "error", "message": date_err}, status=400)
            updates["sale_date"] = sale_date

        if not updates:
            return JsonResponse({"status": "error", "message": "No valid fields provided for update."}, status=400)

        status_code, data = _supabase_request(
            "sales",
            method="PATCH",
            query_params={"id": f"eq.{sale_id}", "vendor_id": f"eq.{vendor_id}"},
            payload=updates,
            user_token=user_token,
        )
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Sale with id '{sale_id}' not found."}, status=404)

        return JsonResponse({"status": "success", "data": data[0]}, status=200)

    if request.method == "DELETE":
        status_code, data = _supabase_request(
            "sales",
            method="DELETE",
            query_params={"id": f"eq.{sale_id}", "vendor_id": f"eq.{vendor_id}"},
            user_token=user_token,
        )
        if status_code >= 400:
            err_code = data.get("code") if isinstance(data, dict) else None
            return JsonResponse({"status": "error", "message": data}, status=404 if err_code == "22P02" else status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Sale with id '{sale_id}' not found."}, status=404)
        return JsonResponse({"status": "success", "message": "Sale deleted successfully.", "data": data[0]}, status=200)

    return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)


@csrf_exempt
def expenses_list(request):
    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    if request.method == "GET":
        params = {"select": "*", "vendor_id": f"eq.{vendor_id}"}
        status_code, data = _supabase_request("expenses", method="GET", query_params=params, user_token=user_token)
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)

        items, meta, err_msg = _apply_sorting_and_pagination(
            data,
            request,
            default_sort="spent_on",
            allowed_sort_fields={"spent_on", "note", "amount", "created_at"},
        )
        if err_msg:
            return JsonResponse({"status": "error", "message": err_msg}, status=400)

        financials, fin_err = _compute_server_profit(vendor_id=vendor_id, user_token=user_token)
        if fin_err:
            return JsonResponse({"status": "error", "message": fin_err[1]}, status=fin_err[0])

        return JsonResponse({
            "status": "success",
            "data": items,
            "pagination": meta,
            "summary": financials,
        }, status=200)

    if request.method == "POST":
        body, err = _parse_json_body(request)
        if err:
            return JsonResponse({"status": "error", "message": err}, status=400)

        note = str(body.get("note") or "").strip()
        if not note:
            return JsonResponse({"status": "error", "message": "'note' is required."}, status=400)

        amount, amount_err = _parse_positive_number(body.get("amount"), "amount", allow_zero=True)
        if amount_err:
            return JsonResponse({"status": "error", "message": amount_err}, status=400)

        spent_on, date_err = _parse_date_str(body.get("spent_on") or date.today().isoformat(), "spent_on")
        if date_err:
            return JsonResponse({"status": "error", "message": date_err}, status=400)

        record = {
            "user_id": vendor_id,
            "vendor_id": vendor_id,
            "note": note,
            "amount": amount,
            "spent_on": spent_on,
        }

        status_code, data = _supabase_request("expenses", method="POST", payload=record, user_token=user_token)
        if status_code >= 400:
            bad_input_codes = {"22P02", "23502", "23503", "23505"}
            err_code = data.get("code") if isinstance(data, dict) else None
            http_status = 400 if err_code in bad_input_codes else status_code
            return JsonResponse({"status": "error", "message": data}, status=http_status)

        created = data[0] if isinstance(data, list) and data else data
        return JsonResponse({"status": "success", "data": created}, status=201)

    return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)


@csrf_exempt
def expenses_detail(request, expense_id):
    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    query = {"id": f"eq.{expense_id}", "vendor_id": f"eq.{vendor_id}", "select": "*"}

    if request.method == "GET":
        status_code, data = _supabase_request("expenses", method="GET", query_params=query, user_token=user_token)
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Expense with id '{expense_id}' not found."}, status=404)
        return JsonResponse({"status": "success", "data": data[0]}, status=200)

    if request.method in ("PUT", "PATCH"):
        body, err = _parse_json_body(request)
        if err:
            return JsonResponse({"status": "error", "message": err}, status=400)

        check_status, existing = _supabase_request("expenses", method="GET", query_params=query, user_token=user_token)
        if check_status >= 400:
            err_code = existing.get("code") if isinstance(existing, dict) else None
            return JsonResponse({"status": "error", "message": existing}, status=404 if err_code == "22P02" else check_status)
        if not existing:
            return JsonResponse({"status": "error", "message": f"Expense with id '{expense_id}' not found."}, status=404)

        updates = {}
        if "note" in body:
            note = str(body.get("note") or "").strip()
            if not note:
                return JsonResponse({"status": "error", "message": "'note' cannot be empty."}, status=400)
            updates["note"] = note

        if "amount" in body:
            amount, amount_err = _parse_positive_number(body.get("amount"), "amount", allow_zero=True)
            if amount_err:
                return JsonResponse({"status": "error", "message": amount_err}, status=400)
            updates["amount"] = amount

        if "spent_on" in body:
            spent_on, date_err = _parse_date_str(body.get("spent_on"), "spent_on")
            if date_err:
                return JsonResponse({"status": "error", "message": date_err}, status=400)
            updates["spent_on"] = spent_on

        if not updates:
            return JsonResponse({"status": "error", "message": "No valid fields provided for update."}, status=400)

        status_code, data = _supabase_request(
            "expenses",
            method="PATCH",
            query_params={"id": f"eq.{expense_id}", "vendor_id": f"eq.{vendor_id}"},
            payload=updates,
            user_token=user_token,
        )
        if status_code >= 400:
            return JsonResponse({"status": "error", "message": data}, status=status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Expense with id '{expense_id}' not found."}, status=404)

        return JsonResponse({"status": "success", "data": data[0]}, status=200)

    if request.method == "DELETE":
        status_code, data = _supabase_request(
            "expenses",
            method="DELETE",
            query_params={"id": f"eq.{expense_id}", "vendor_id": f"eq.{vendor_id}"},
            user_token=user_token,
        )
        if status_code >= 400:
            err_code = data.get("code") if isinstance(data, dict) else None
            return JsonResponse({"status": "error", "message": data}, status=404 if err_code == "22P02" else status_code)
        if not data:
            return JsonResponse({"status": "error", "message": f"Expense with id '{expense_id}' not found."}, status=404)
        return JsonResponse({"status": "success", "message": "Expense deleted successfully.", "data": data[0]}, status=200)

    return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)


def profit_summary(request):
    """Server-side profit calculation endpoint: profit = sales - expenses."""
    if request.method != "GET":
        return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)

    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    financials, err = _compute_server_profit(vendor_id=vendor_id, user_token=user_token)
    if err:
        return JsonResponse({"status": "error", "message": err[1]}, status=err[0])

    return JsonResponse({"status": "success", "data": financials}, status=200)


def weekly_profit(request):
    """Analytics endpoint calculating weekly sales, weekly expenses, and weekly profit."""
    if request.method != "GET":
        return JsonResponse({"status": "error", "message": "Method not allowed."}, status=405)

    vendor_id, user_token, auth_err = _get_authenticated_vendor(request)
    if auth_err:
        return auth_err

    week_start_param = request.GET.get("week_start")

    if week_start_param:
        parsed_start, date_err = _parse_date_str(week_start_param, "week_start")
        if date_err:
            return JsonResponse({"status": "error", "message": date_err}, status=400)
        start_date = datetime.strptime(parsed_start, "%Y-%m-%d").date()
        end_date = start_date + timedelta(days=6)
    else:
        end_date = date.today()
        start_date = end_date - timedelta(days=6)

    params = {"select": "*", "vendor_id": f"eq.{vendor_id}"}

    sales_status, sales_data = _supabase_request("sales", method="GET", query_params=params, user_token=user_token)
    if sales_status >= 400:
        return JsonResponse({"status": "error", "message": sales_data}, status=sales_status)

    exp_status, exp_data = _supabase_request("expenses", method="GET", query_params=params, user_token=user_token)
    if exp_status >= 400:
        return JsonResponse({"status": "error", "message": exp_data}, status=exp_status)

    start_str = start_date.isoformat()
    end_str = end_date.isoformat()

    weekly_sales_rows = [
        r for r in sales_data
        if r.get("sale_date") and start_str <= r["sale_date"][:10] <= end_str
    ]
    weekly_expense_rows = [
        r for r in exp_data
        if r.get("spent_on") and start_str <= r["spent_on"][:10] <= end_str
    ]

    total_weekly_sales = sum(_row_sale_total(r) for r in weekly_sales_rows)
    total_weekly_expenses = sum(float(r.get("amount") or 0) for r in weekly_expense_rows)
    net_weekly_profit = total_weekly_sales - total_weekly_expenses

    daily_breakdown = []
    for offset in range(7):
        day_str = (start_date + timedelta(days=offset)).isoformat()
        day_sales = sum(
            _row_sale_total(r)
            for r in weekly_sales_rows
            if r.get("sale_date", "")[:10] == day_str
        )
        day_expenses = sum(
            float(r.get("amount") or 0)
            for r in weekly_expense_rows
            if r.get("spent_on", "")[:10] == day_str
        )
        daily_breakdown.append({
            "date": day_str,
            "sales": round(day_sales, 2),
            "expenses": round(day_expenses, 2),
            "profit": round(day_sales - day_expenses, 2),
        })

    return JsonResponse({
        "status": "success",
        "data": {
            "week_start": start_str,
            "week_end": end_str,
            "weekly_sales": round(total_weekly_sales, 2),
            "weekly_expenses": round(total_weekly_expenses, 2),
            "weekly_profit": round(net_weekly_profit, 2),
            "daily_breakdown": daily_breakdown,
        },
    }, status=200)