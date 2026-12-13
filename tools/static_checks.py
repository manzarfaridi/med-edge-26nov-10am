#!/usr/bin/env python3
"""Checks that need no server and no database:
  1. every backend file compiles and uses no undefined name;
  2. every `from module import name` between backend files points at something that really exists;
  3. a route list: who may call each route, and whether any GET route writes to the database (which would break the read-only "View as");
  4. every API call in the frontend (frontend/public/js/*.js) matches a real backend route.

    python tools/static_checks.py
"""
import ast
import builtins
import glob
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BACKEND = os.path.join(ROOT, "backend")
JS = os.path.join(ROOT, "frontend", "public", "js")
problems = []


def names_in(tree):
    defined = set(dir(builtins)) | {"__file__"}
    for n in ast.walk(tree):
        if isinstance(n, (ast.Import, ast.ImportFrom)):
            for a in n.names:
                defined.add((a.asname or a.name).split(".")[0])
        elif isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            defined.add(n.name)
        elif isinstance(n, ast.Name) and isinstance(n.ctx, (ast.Store, ast.Del)):
            defined.add(n.id)
        elif isinstance(n, ast.ExceptHandler) and n.name:
            defined.add(n.name)
        elif isinstance(n, ast.arg):
            defined.add(n.arg)
    return defined


files = sorted(f for f in glob.glob(os.path.join(BACKEND, "*.py")))
local = {os.path.basename(f)[:-3]: ast.parse(open(f).read()) for f in files}
exported = {m: names_in(t) for m, t in local.items()}

print("1. undefined names and imports")
for mod, tree in local.items():
    used = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load)}
    missing = sorted(used - names_in(tree))
    if missing:
        problems.append(f"{mod}.py uses undefined names: {missing}")
    for n in ast.walk(tree):
        if isinstance(n, ast.ImportFrom) and n.module in local and n.level == 0:
            for a in n.names:
                if a.name not in exported[n.module]:
                    problems.append(f"{mod}.py imports {a.name} from {n.module}, which does not define it")
print(f"   {len(local)} backend files checked")

print("2. routes")
AUTH = {"get_current_user", "require_admin", "require_company", "require_rep", "require_distributor", "company_feature", "rep_feature", "get_optional_user", "require_pro"}
routes = []
for mod, tree in local.items():
    if not mod.startswith("routes_"):
        continue
    src = open(os.path.join(BACKEND, mod + ".py")).read()
    routers = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and getattr(node.value.func, "id", "") == "APIRouter":
            prefix, auth = "", set()
            for kw in node.value.keywords:
                if kw.arg == "prefix":
                    prefix = ast.literal_eval(kw.value)
                if kw.arg == "dependencies":
                    auth |= {x.id for x in ast.walk(kw.value) if isinstance(x, ast.Name) and x.id in AUTH}
            for t in node.targets:
                routers[t.id] = (prefix, auth)
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for dec in node.decorator_list:
                if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute) and dec.func.attr in ("get", "post", "put", "delete", "patch") \
                        and isinstance(dec.func.value, ast.Name) and dec.func.value.id in routers:
                    prefix, auth = routers[dec.func.value.id]
                    auth = set(auth) | {x.id for x in ast.walk(dec) if isinstance(x, ast.Name) and x.id in AUTH}
                    for d in node.args.defaults + [k for k in node.args.kw_defaults if k is not None]:
                        auth |= {x.id for x in ast.walk(d) if isinstance(x, ast.Name) and x.id in AUTH}
                    body = ast.get_source_segment(src, node) or ""
                    writes = bool(re.search(r"\.(insert_one|insert_many|update_one|update_many|delete_one|delete_many|find_one_and_update|replace_one)\(", body))
                    routes.append({"method": dec.func.attr.upper(), "path": prefix + (ast.literal_eval(dec.args[0]) if dec.args else ""), "auth": auth, "writes": writes, "module": mod})
groups = {}
for r in routes:
    a = r["auth"]
    key = "admin" if "require_admin" in a else "company" if {"require_company", "company_feature"} & a else "rep" if {"require_rep", "rep_feature"} & a else \
        "distributor" if "require_distributor" in a else "Pro" if "require_pro" in a else "logged in" if "get_current_user" in a else "optional login" if "get_optional_user" in a else "PUBLIC"
    groups.setdefault(key, []).append(r)
print("   " + ", ".join(f"{k}: {len(v)}" for k, v in sorted(groups.items())) + f"  (total {len(routes)})")
for r in groups.get("PUBLIC", []):
    if r["method"] != "GET":
        print(f"   public {r['method']} {r['path']}   (writes to the database: {r['writes']})")
for r in routes:
    if r["method"] == "GET" and r["writes"]:
        problems.append(f"GET {r['path']} writes to the database (the read-only View as would not be read-only)")

print("3. frontend API calls")
def norm(p):
    return re.sub(r"\{[^}]+\}", "{}", p.rstrip("/") or "/")
backend = {(r["method"], norm(r["path"])) for r in routes}
calls = set()
for f in glob.glob(os.path.join(JS, "*.js")):
    src = open(f).read()
    for m in re.finditer(r"\b(get|post|del|put|patch)\(\s*([`\"'])(/[^`\"']*)\2", src):
        calls.add(({"get": "GET", "post": "POST", "del": "DELETE", "put": "PUT", "patch": "PATCH"}[m.group(1)], norm("/api" + re.sub(r"\$\{[^}]+\}", "{}", m.group(3)).split("?")[0])))
    for m in re.finditer(r"request\(\s*\"(GET|POST|PUT|DELETE|PATCH)\"\s*,\s*([`\"'])(/[^`\"']*)\2", src):
        calls.add((m.group(1), norm("/api" + re.sub(r"\$\{[^}]+\}", "{}", m.group(3)).split("?")[0])))
    for m in re.finditer(r"fileBlobUrl\(\s*([`\"'])(/[^`\"']*)\1", src):
        calls.add(("GET", norm("/api" + re.sub(r"\$\{[^}]+\}", "{}", m.group(2)).split("?")[0])))
missing = sorted(c for c in calls if c not in backend)
print(f"   {len(calls)} calls found")
for c in missing:
    problems.append(f"the frontend calls {c[0]} {c[1]} but no backend route matches")

print()
if problems:
    print("PROBLEMS:")
    for p in problems:
        print("  -", p)
    sys.exit(1)
print("All static checks passed.")
