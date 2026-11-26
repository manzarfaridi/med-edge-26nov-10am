# Med-Edge API entry point: wires routers, CORS, indexes, storage and seed data.
import asyncio
import logging
from contextlib import suppress

from fastapi import FastAPI
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware

import routes_admin
import routes_auth
import routes_distributor_panel
import routes_distributors
import routes_orders
import routes_reports
import routes_payments
import routes_public
import routes_managers
import routes_site
from config import CORS_ORIGINS
from database import client, ensure_indexes
from seed import seed_database
from storage import init_storage

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("med-edge")

app = FastAPI(title="Med-Edge API")

for module in (routes_public, routes_auth, routes_orders, routes_payments, routes_admin, routes_distributors,
               routes_distributor_panel, routes_reports):
    app.include_router(module.router)
app.include_router(routes_site.router)
app.include_router(routes_site.admin)
app.include_router(routes_managers.admin)

# The site sends its login token in an Authorization header, not cookies, so credentials are not needed.
# (allow_credentials with "*" is the unsafe combination this used to have.)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=CORS_ORIGINS,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.on_event("startup")
async def startup():
    if "*" in CORS_ORIGINS:
        logger.warning("CORS_ORIGINS is not set: any website may call this API. Set it to your real domain(s).")
    app.state.index_task = asyncio.create_task(ensure_indexes())
    await seed_database()
    await routes_site.seed_site()
    try:
        await run_in_threadpool(init_storage)
        logger.info("Storage initialized")
    except Exception as exc:  # uploads retry init on first use
        logger.error("Storage init failed: %s", exc)


@app.on_event("shutdown")
async def shutdown():
    app.state.index_task.cancel()
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()
