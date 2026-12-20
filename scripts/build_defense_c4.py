#!/usr/bin/env python3
"""
Slide-Ready & Committee-Ready C4 Model — Level 2: Container Diagram (C.T Mart SFWMS)
Zero floating arrows: every line connects directly from container border to container border
with explicit junction nodes and spatial proximity layout.

Usage:
    python scripts/build_defense_c4.py
"""

import argparse
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_OUT_PNG = ROOT_DIR / "docs" / "C4_Container_Defense.png"
DEFAULT_OUT_HTML = ROOT_DIR / "docs" / "C4_Container_Defense.html"

LOGOS = {
    "react": """<svg viewBox="0 0 24 24" width="17" height="17"><circle cx="12" cy="12" r="2.2" fill="#61DAFB"/><g stroke="#61DAFB" stroke-width="1.4" fill="none"><ellipse rx="10" ry="4.2" cx="12" cy="12"/><ellipse rx="10" ry="4.2" cx="12" cy="12" transform="rotate(60 12 12)"/><ellipse rx="10" ry="4.2" cx="12" cy="12" transform="rotate(120 12 12)"/></g></svg>""",
    "vite": """<svg viewBox="0 0 24 24" width="17" height="17"><path d="M21 4L12.5 21.5c-.3.6-1.1.6-1.4 0L3 4c-.3-.7.3-1.4 1-.1L12 6l8-2.1c.7-.2 1.3.5 1 1.1z" fill="#646CFF"/><path d="M15.5 2.5L9.8 12.2h3.5l-1.8 6.8 6.5-8.8h-3.6l2.6-7.7z" fill="#FFD62E"/></svg>""",
    "ts": """<svg viewBox="0 0 24 24" width="17" height="17"><rect x="2" y="2" width="20" height="20" rx="3" fill="#3178C6"/><text x="12" y="16.5" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="11" fill="#FFF">TS</text></svg>""",
    "threejs": """<svg viewBox="0 0 24 24" width="17" height="17"><polygon points="12,2 22,20 2,20" fill="none" stroke="#FFF" stroke-width="1.9"/><polygon points="12,8 17,18 7,18" fill="none" stroke="#93C5FD" stroke-width="1.5"/></svg>""",
    "nextjs": """<svg viewBox="0 0 24 24" width="17" height="17"><circle cx="12" cy="12" r="10" fill="#0F172A" stroke="#FFF" stroke-width="1.3"/><path d="M8 16V8l8.5 10.5M15.5 8v5" stroke="#FFF" stroke-width="1.9" stroke-linecap="round" fill="none"/></svg>""",
    "tailwind": """<svg viewBox="0 0 24 24" width="17" height="17"><path d="M12 6c-2.7 0-4.3 1.3-5 4 1-1.3 2.2-1.8 3.5-1.5.8.2 1.3.8 1.9 1.4 1 1 2.1 2.1 4.6 2.1 2.7 0 4.3-1.3 5-4-1 1.3-2.2 1.8-3.5 1.5-.8-.2-1.3-.8-1.9-1.4C15.6 7.1 14.5 6 12 6zm-5 6c-2.7 0-4.3 1.3-5 4 1-1.3 2.2-1.8 3.5-1.5.8.2 1.3.8 1.9 1.4 1 1 2.1 2.1 4.6 2.1 2.7 0 4.3-1.3 5-4-1 1.3-2.2 1.8-3.5 1.5-.8-.2-1.3-.8-1.9-1.4C10.6 13.1 9.5 12 7 12z" fill="#38BDF8"/></svg>""",
    "expo": """<svg viewBox="0 0 24 24" width="17" height="17"><path d="M12 4L3.5 19h3.2L12 9.2 17.3 19h3.2L12 4z" fill="#FFF"/></svg>""",
    "capacitor": """<svg viewBox="0 0 24 24" width="17" height="17"><path d="M12 2l9 9-3.5 3.5L12 9l-5.5 5.5L3 11l9-9zm0 11l5.5 5.5L14 22l-2-2-2 2-3.5-3.5L12 13z" fill="#38BDF8"/></svg>""",
    "socketio": """<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="9.5" fill="none" stroke="#FFF" stroke-width="1.8"/><path d="M13.5 6.5L8.5 13h3.8l-1.8 4.5 5-6.5h-3.8l1.8-4.5z" fill="#FFF"/></svg>""",
    "nginx": """<svg viewBox="0 0 24 24" width="22" height="22"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="#009639" stroke="#FFF" stroke-width="1.3"/><path d="M8.5 16.5v-9l7 9v-9" stroke="#FFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>""",
    "nestjs": """<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="10.5" fill="#E0234E"/><path d="M7.5 15.5c1-4.5 3.5-7 6.5-7 2 0 3.2 1.2 2.8 3-.5 2-2.6 2.5-3.8 1.5 1.3-.3 1.8-1.2 1.2-2-.8-.9-2.8-.2-3.8 2.2-.6 1.5-.3 3.2.8 4.3-1.5-.2-3-.9-3.7-2z" fill="#FFF"/></svg>""",
    "postgres": """<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="10.5" fill="#336791" stroke="#FFF" stroke-width="1.1"/><path d="M8.5 10.5c0-2.5 1.8-4 3.5-4s3.5 1.5 3.5 4c0 2-.8 3.5-1.5 4.2v2.8c0 .8-.7 1.3-1.4 1-.6-.2-.6-.9-.6-1.5v-2c-.7.1-1.3 0-1.9-.3-.9-.6-1.6-2-1.6-4.2z" fill="#FFF"/><circle cx="10.8" cy="9.8" r=".8" fill="#336791"/><circle cx="13.4" cy="9.8" r=".8" fill="#336791"/></svg>""",
    "redis": """<svg viewBox="0 0 24 24" width="18" height="18"><polygon points="12,3 21,7.5 12,12 3,7.5" fill="#DC382D" stroke="#FFF" stroke-width="1.1"/><path d="M3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5" stroke="#FCA5A5" stroke-width="1.8" fill="none"/></svg>""",
    "rabbitmq": """<svg viewBox="0 0 24 24" width="18" height="18"><rect x="2" y="2" width="20" height="20" rx="4" fill="#FF6600"/><path d="M7 6h2.2v5H11V6h2.2v5H17v7H7V6z" fill="#FFF"/><rect x="12.5" y="13.2" width="2.2" height="2.2" fill="#FF6600"/></svg>""",
    "minio": """<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="12" r="10" fill="#C72E49" stroke="#FFF" stroke-width="1.1"/><path d="M6.5 16V8.5L12 13.5l5.5-5V16" stroke="#FFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>""",
    "mosquitto": """<svg viewBox="0 0 24 24" width="18" height="18"><rect x="2" y="2" width="20" height="20" rx="4" fill="#3C5280" stroke="#FFF" stroke-width="1.1"/><circle cx="7" cy="17" r="1.8" fill="#A855F7"/><path d="M7 12a5 5 0 0 1 5 5M7 7.5a9.5 9.5 0 0 1 9.5 9.5" stroke="#E9D5FF" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>""",
    "influxdb": """<svg viewBox="0 0 24 24" width="18" height="18"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="#020617" stroke="#22ADF6" stroke-width="1.6"/><polygon points="12,6.5 17,9.5 17,14.5 12,17.5 7,14.5 7,9.5" fill="none" stroke="#22ADF6" stroke-width="1.5"/></svg>""",
    "sqlite": """<svg viewBox="0 0 24 24" width="16" height="16"><rect x="3" y="3" width="18" height="18" rx="3" fill="#0F80CC"/><path d="M7 9h10M7 13h10M7 17h6" stroke="#FFF" stroke-width="1.8" stroke-linecap="round"/></svg>""",
    "esp32": """<svg viewBox="0 0 24 24" width="19" height="19"><rect x="6" y="6" width="12" height="12" rx="2" fill="#E7352C" stroke="#FFF" stroke-width="1.3"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" stroke="#FFF" stroke-width="1.6" stroke-linecap="round"/><text x="12" y="13.8" text-anchor="middle" font-family="Arial,sans-serif" font-weight="800" font-size="5.5" fill="#FFF">MCU</text></svg>""",
    "maps": """<svg viewBox="0 0 24 24" width="19" height="19"><path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7z" fill="#10B981" stroke="#FFF" stroke-width="1.2"/><circle cx="12" cy="9" r="2.6" fill="#FFF"/></svg>""",
    "sms": """<svg viewBox="0 0 24 24" width="19" height="19"><rect x="3" y="4" width="18" height="13" rx="3" fill="#0284C7" stroke="#FFF" stroke-width="1.2"/><path d="M7 17v4l4-4" fill="#0284C7"/><circle cx="8.5" cy="10.5" r="1.2" fill="#FFF"/><circle cx="12" cy="10.5" r="1.2" fill="#FFF"/><circle cx="15.5" cy="10.5" r="1.2" fill="#FFF"/></svg>""",
    "vnpay": """<svg viewBox="0 0 24 24" width="19" height="19"><rect x="2" y="4" width="20" height="16" rx="3" fill="#005BAA" stroke="#FFF" stroke-width="1.2"/><path d="M6 9l3.5 6L13 9" stroke="#ED1C24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M14.5 9h3.5M14.5 12h3M14.5 15h3.5" stroke="#FFF" stroke-width="1.6" stroke-linecap="round"/></svg>""",
    "emqx": """<svg viewBox="0 0 24 24" width="19" height="19"><polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="#00B173" stroke="#FFF" stroke-width="1.2"/><circle cx="12" cy="12" r="3" fill="#FFF"/><path d="M12 5v4M12 15v4M6 8.5l3.5 2M14.5 13.5l3.5 2" stroke="#FFF" stroke-width="1.4"/></svg>""",
}


def logos_html(keys):
    return '<div class="logo-row">' + "".join(
        f'<span class="logo-chip">{LOGOS[k]}</span>' for k in keys if k in LOGOS
    ) + "</div>"


PERSONS = [
    {"id": "p0", "name": "Admin / Manager / Sales", "desc": "3D Twin, IoT, ROP &amp; sales"},
    {"id": "p1", "name": "Customer", "desc": "Online ordering &amp; tracking"},
    {"id": "p2", "name": "Warehouse_staff", "desc": "Inbound QC, Wave &amp; PTL"},
    {"id": "p3", "name": "Driver", "desc": "VRP routes, e-POD &amp; COD"},
]

CLIENTS = [
    {"id": "c0", "name": "Web Dashboard", "stereo": "[Web App · React 19, Vite, Three.js]", "desc": "3D Digital Twin, IoT &amp; VRP", "logos": ["react", "vite", "ts", "threejs"]},
    {"id": "c1", "name": "Customer Web", "stereo": "[Web SSR · Next.js 16, Tailwind]", "desc": "Storefront &amp; live chat", "logos": ["nextjs", "react", "tailwind", "socketio"]},
    {"id": "c2", "name": "Staff App", "stereo": "[Mobile/PWA · Expo 54, Capacitor]", "desc": "QC scan, Wave 3D &amp; PTL", "logos": ["react", "expo", "capacitor", "threejs"]},
    {"id": "c3", "name": "Driver App", "stereo": "[Mobile · Expo 54, Socket.IO]", "desc": "VRP GPS, reefer &amp; e-POD", "logos": ["react", "expo", "socketio"]},
]

# Spatially aligned 6 x 2 layout so EVERY external API & Data Store connects directly with ZERO floating lines:
#   Col 6 Row 1: user-service  --> directly right to eSMS Gateway API
#   Col 6 Row 2: order-service <-> directly right to VNPAY Sandbox
#   Col 5 Row 2: iot-service   --> straight down to Mosquitto 2.0 & right-down to InfluxDB 2.7
SERVICES = [
    # Row 1
    {"id": "s-prod", "name": "product-service (:3010)", "tech": "NestJS · TypeORM · Redis", "desc": "SKUs, Flash Sale, Voucher", "db": "PG: sfwms_product", "logos": ["nestjs", "redis"], "kind": "domain"},
    {"id": "s-wh", "name": "warehouse-service (:3005)", "tech": "NestJS · Socket.IO", "desc": "Hubs &amp; 3D rack topology", "db": "PG: sfwms_warehouse", "logos": ["nestjs", "socketio"], "kind": "domain"},
    {"id": "s-inv", "name": "inventory-service (:3011)", "tech": "NestJS · Arrhenius–AHP", "desc": "Adaptive FEFO &amp; ATP", "db": "PG: sfwms_inventory", "logos": ["nestjs", "rabbitmq"], "kind": "ai"},
    {"id": "s-inb", "name": "inbound-service (:3006)", "tech": "NestJS · Holt-Winters", "desc": "QC &amp; Bayesian ROP", "db": "PG: sfwms_inbound", "logos": ["nestjs", "redis"], "kind": "ai"},
    {"id": "s-out", "name": "outbound-service (:3007)", "tech": "NestJS · Outbox · MQTT", "desc": "Wave Picking &amp; PTL", "db": "PG: sfwms_outbound", "logos": ["nestjs", "mosquitto"], "kind": "domain"},
    {"id": "s-user", "name": "user-service (:3012)", "tech": "NestJS · JWT · RBAC", "desc": "5 RBAC roles &amp; OTP", "db": "PG: sfwms_auth", "logos": ["nestjs", "postgres"], "kind": "domain"},

    # Row 2
    {"id": "s-trn", "name": "transport-service (:3013)", "tech": "NestJS · TypeORM · VRP", "desc": "Cold fleet &amp; 3PL", "db": "PG: sfwms_transport", "logos": ["nestjs", "postgres"], "kind": "domain"},
    {"id": "s-rep", "name": "report-service (:3008)", "tech": "NestJS · TypeORM · ExcelJS", "desc": "KPI BI &amp; Excel export", "db": "PG: sfwms_report", "logos": ["nestjs", "postgres"], "kind": "ai"},
    {"id": "s-ai", "name": "ai-service (:3003)", "tech": "NestJS · Redis · SQLite", "desc": "Forecast &amp; anomaly AI", "db": "SQLite + Redis (No PG)", "logos": ["nestjs", "redis", "sqlite"], "kind": "ai"},
    {"id": "s-ntf", "name": "notification-service", "tech": "NestJS · Socket.IO · Redis", "desc": "Real-time alert push", "db": "Redis Pub/Sub (No PG)", "logos": ["nestjs", "socketio"], "kind": "iot"},
    {"id": "s-iot", "name": "iot-service (:3002)", "tech": "NestJS · MQTT · SQLite", "desc": "IoT telemetry &amp; PTL", "db": "SQLite + Influx (No PG)", "logos": ["nestjs", "sqlite", "mosquitto"], "kind": "iot"},
    {"id": "s-ord", "name": "order-service (:3004)", "tech": "NestJS · VRP · VNPAY", "desc": "OMS, VRP &amp; COD", "db": "PG: sfwms_order", "logos": ["nestjs", "socketio"], "kind": "domain"},
]

DATA_STORES = [
    {"id": "d-pg", "kind": "cyl", "name": "PostgreSQL 15", "stereo": "[Database · :5432]", "desc": "9 Isolated DBs + Outbox", "logo": "postgres"},
    {"id": "d-redis", "kind": "cyl", "name": "Redis 7.0", "stereo": "[Cache &amp; Pub/Sub · :6379]", "desc": "ATP/AI cache &amp; alerts", "logo": "redis"},
    {"id": "d-rmq", "kind": "queue", "name": "RabbitMQ 3", "stereo": "[Queue · AMQP :5672]", "desc": "sfwms.events (Outbox)", "logo": "rabbitmq"},
    {"id": "d-minio", "kind": "cyl", "name": "MinIO S3", "stereo": "[Object Store · :9000]", "desc": "SKU, QC &amp; e-POD files", "logo": "minio"},
    {"id": "d-mqtt", "kind": "queue", "name": "Mosquitto 2.0", "stereo": "[Queue · MQTT :1883]", "desc": "Local broker wh006/#", "logo": "mosquitto"},
    {"id": "d-influx", "kind": "cyl", "name": "InfluxDB 2.7", "stereo": "[Time-Series · :8086]", "desc": "Climate sensor_data", "logo": "influxdb"},
]

EXTERNALS = [
    {"id": "e-goong", "hw": False, "name": "Goong Maps / OSM", "stereo": "[External System]", "desc": "Map tiles, geocoding &amp; routes", "logo": "maps"},
    {"id": "e-esms", "hw": False, "name": "eSMS Gateway API", "stereo": "[External System]", "desc": "OTP SMS &amp; delivery receipt", "logo": "sms"},
    {"id": "e-vnpay", "hw": False, "name": "VNPAY Sandbox", "stereo": "[External System]", "desc": "Payment &amp; IPN webhook", "logo": "vnpay"},
    {"id": "e-emqx", "hw": False, "name": "EMQX Cloud Broker", "stereo": "[External · MQTT]", "desc": "Failover broker bridged w/ Mosquitto", "logo": "emqx"},
    {"id": "e-esp32", "hw": True, "name": "ESP32 IoT Edge Node", "stereo": "[Hardware · PlatformIO C++]", "desc": "SHT30, OLED &amp; 3 PTL shelves", "logo": "esp32"},
]


def build_html() -> str:
    persons_html = "\n".join(
        f"""
        <div class="c4-person" id="{p['id']}">
          <div class="c4-person-head"></div>
          <div class="c4-person-body">
            <div class="name">{p['name']}</div>
            <div class="desc">{p['desc']}</div>
          </div>
        </div>"""
        for p in PERSONS
    )

    clients_html = "\n".join(
        f"""
        <div class="c4-client" id="{c['id']}">
          <div class="c-head">
            <div class="c-name">{c['name']}</div>
            {logos_html(c['logos'])}
          </div>
          <div class="c-stereo">{c['stereo']}</div>
          <div class="c-desc">{c['desc']}</div>
        </div>"""
        for c in CLIENTS
    )

    data_html_parts = []
    for d in DATA_STORES:
        if d["kind"] == "cyl":
            shape = """
            <svg class="shape-bg" viewBox="0 0 210 132" preserveAspectRatio="none">
              <path d="M 2,16 L 2,116 A 103,14 0 0,0 208,116 L 208,16 Z" fill="#1E4E8C" stroke="#13345E" stroke-width="2.2"/>
              <ellipse cx="105" cy="16" rx="103" ry="14" fill="#3B82C4" stroke="#13345E" stroke-width="2.2"/>
            </svg>"""
        else:
            shape = """
            <svg class="shape-bg" viewBox="0 0 210 132" preserveAspectRatio="none">
              <path d="M 16,6 L 194,6 A 14,60 0 0,1 194,126 L 16,126 A 14,60 0 0,1 16,6 Z" fill="#2563EB" stroke="#1E40AF" stroke-width="2.2"/>
              <ellipse cx="194" cy="66" rx="14" ry="60" fill="#60A5FA" stroke="#1E40AF" stroke-width="2.2"/>
            </svg>"""
        data_html_parts.append(
            f"""
        <div class="c4-cyl{' queue' if d['kind']=='queue' else ''}" id="{d['id']}">
          {shape}
          <div class="inner">
            <div class="db-title">
              <span class="logo-chip">{LOGOS[d['logo']]}</span>
              <span class="c-name">{d['name']}</span>
            </div>
            <div class="c-stereo">{d['stereo']}</div>
            <div class="c-desc">{d['desc']}</div>
          </div>
        </div>"""
        )
    data_html = "\n".join(data_html_parts)

    externals_html = "\n".join(
        f"""
        <div class="c4-ext{' hw' if e['hw'] else ''}" id="{e['id']}">
          <div class="ext-title">
            <span class="logo-chip">{LOGOS[e['logo']]}</span>
            <span class="c-name">{e['name']}</span>
          </div>
          <div class="c-stereo">{e['stereo']}</div>
          <div class="c-desc">{e['desc']}</div>
        </div>"""
        for e in EXTERNALS
    )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>C4 Model (Level 2: Container Diagram) — C.T Mart SFWMS</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: 1980px;
    height: 1215px;
    background: #FFFFFF;
    font-family: 'Segoe UI', 'Liberation Sans', Arial, sans-serif;
    color: #0F172A;
    overflow: hidden;
  }}
  .page {{
    position: relative;
    width: 1980px;
    height: 1215px;
    padding: 14px 22px 14px 22px;
    background: #FFFFFF;
  }}

  .top-header {{
    display: flex; justify-content: space-between; align-items: center;
    border-bottom: 3px solid #08427B; padding-bottom: 7px; margin-bottom: 12px;
  }}
  .top-header h1 {{ font-size: 24px; font-weight: 800; color: #08427B; letter-spacing: -0.2px; }}
  .top-header .badge-c4 {{
    background: #08427B; color: #FFFFFF; font-size: 13px; font-weight: 800;
    padding: 7px 15px; border-radius: 5px; letter-spacing: 0.4px;
  }}

  .logo-row {{ display: inline-flex; align-items: center; gap: 3px; flex-wrap: nowrap; }}
  .logo-chip {{
    display: inline-flex; align-items: center; justify-content: center;
    background: rgba(255, 255, 255, 0.16); border: 1px solid rgba(255, 255, 255, 0.30);
    border-radius: 4px; padding: 2px; line-height: 1; flex-shrink: 0;
  }}

  /* Persons */
  .persons-row {{
    display: grid; grid-template-columns: repeat(4, 1fr);
    width: 1416px; padding: 0 24px; gap: 14px; margin-bottom: 46px;
    position: relative; z-index: 10;
  }}
  .c4-person {{ display: flex; flex-direction: column; align-items: center; }}
  .c4-person-head {{
    width: 34px; height: 34px; border-radius: 50%;
    background: #08427B; border: 2px solid #06315C; margin-bottom: -10px; z-index: 2;
  }}
  .c4-person-body {{
    width: 100%; background: #08427B; border: 2px solid #06315C; border-radius: 12px;
    padding: 13px 10px 8px 10px; text-align: center; color: #FFFFFF;
  }}
  .c4-person-body .name {{ font-size: 15.5px; font-weight: 800; }}
  .c4-person-body .desc {{ font-size: 12.2px; color: #F1F5F9; line-height: 1.25; margin-top: 2px; }}

  /* Main Area */
  .main-area {{
    display: grid; grid-template-columns: 1416px 334px; gap: 186px;
    align-items: stretch; position: relative; z-index: 10;
  }}

  .system-boundary {{
    border: 2.5px dashed #475569; border-radius: 10px; background: #F8FAFC;
    padding: 28px 24px 52px 24px; position: relative; display: flex; flex-direction: column;
  }}
  .boundary-footer {{
    position: absolute; bottom: 10px; left: 20px; font-size: 13px; font-weight: 800; color: #0F172A;
  }}
  .boundary-footer span {{ font-weight: 600; color: #475569; font-size: 11.8px; margin-left: 6px; }}

  /* Clients */
  .c4-clients {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }}
  .c4-client {{
    background: #1168BD; border: 2px solid #0B4D8C; border-radius: 7px;
    padding: 8px 10px; color: #FFFFFF; text-align: center;
  }}
  .c-head {{ display: flex; flex-direction: column; align-items: center; gap: 4px; margin-bottom: 3px; }}
  .c4-client .c-name {{ font-size: 15.5px; font-weight: 800; }}
  .c4-client .c-stereo {{ font-size: 11.2px; color: #DBEAFE; font-weight: 700; margin-bottom: 2px; }}
  .c4-client .c-desc {{ font-size: 12.2px; color: #F8FAFC; line-height: 1.24; }}

  /* Reverse Proxy */
  .c4-gateway {{
    background: #0B4F94; border: 2px solid #073869; border-radius: 7px;
    padding: 10px 16px; color: #FFFFFF; display: flex; justify-content: space-between; align-items: center;
  }}
  .gw-left {{ display: flex; align-items: center; gap: 11px; }}
  .c4-gateway .c-name {{ font-size: 16px; font-weight: 800; }}
  .c4-gateway .c-stereo {{ font-size: 11.8px; color: #BFDBFE; font-weight: 700; margin-top: 1px; }}
  .c4-gateway .c-desc {{ font-size: 12px; color: #F1F5F9; text-align: right; line-height: 1.3; }}

  .c4-gap-sm {{ height: 52px; }}
  .c4-gap-gw {{ height: 56px; }}
  .c4-gap-rows {{ height: 42px; }}
  .c4-gap-data {{ height: 128px; }}

  /* Microservices */
  .c4-svc-row {{ display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px; }}
  .c4-svc {{
    border-radius: 7px; padding: 8px 8px; color: #FFFFFF; text-align: center;
    display: flex; flex-direction: column; justify-content: space-between;
  }}
  .c4-svc.kind-domain {{ background: #2563EB; border: 1.8px solid #1D4ED8; }}
  .c4-svc.kind-ai {{ background: #0D9488; border: 1.8px solid #0F766E; }}
  .c4-svc.kind-iot {{ background: #4F46E5; border: 1.8px solid #3730A3; }}
  .svc-top {{ display: flex; justify-content: space-between; align-items: center; gap: 3px; margin-bottom: 3px; }}
  .c4-svc .c-name {{ font-size: 13px; font-weight: 800; text-align: left; line-height: 1.15; }}
  .c4-svc .c-stereo {{ font-size: 10.6px; color: #E0F2FE; font-weight: 700; margin-bottom: 2px; }}
  .c4-svc .c-desc {{ font-size: 11.8px; color: #FFFFFF; line-height: 1.22; margin-bottom: 4px; }}
  .c4-svc .c-db {{
    background: rgba(15, 23, 42, 0.30); border-radius: 4px; padding: 2.5px 4px;
    font-size: 10.8px; font-weight: 700; color: #F8FAFC;
  }}

  /* Data & Messaging Plane */
  .c4-data-row {{ display: grid; grid-template-columns: repeat(6, 1fr); gap: 12px; align-items: stretch; }}
  .c4-cyl {{
    position: relative; height: 136px; display: flex; flex-direction: column;
    justify-content: center; align-items: center; text-align: center;
    padding: 20px 8px 6px 8px; color: #FFFFFF;
  }}
  .c4-cyl svg.shape-bg {{ position: absolute; inset: 0; width: 100%; height: 100%; z-index: 0; }}
  .c4-cyl .inner {{ position: relative; z-index: 2; }}
  .c4-cyl.queue {{ padding: 8px 18px 8px 10px; }}
  .db-title {{ display: flex; align-items: center; justify-content: center; gap: 5px; margin-bottom: 3px; }}
  .c4-cyl .c-name {{ font-size: 14.5px; font-weight: 800; }}
  .c4-cyl .c-stereo {{ font-size: 10.8px; color: #DBEAFE; font-weight: 700; margin-bottom: 3px; }}
  .c4-cyl .c-desc {{ font-size: 11.6px; color: #F8FAFC; line-height: 1.22; }}

  /* External Systems */
  .external-col {{ display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }}
  .c4-ext {{
    background: #64748B; border: 2px solid #475569; border-radius: 7px;
    padding: 10px 12px; color: #FFFFFF; text-align: center;
  }}
  .c4-ext.hw {{ background: #334155; border-color: #1E293B; }}
  .ext-title {{ display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 3px; }}
  .c4-ext .c-name {{ font-size: 14.5px; font-weight: 800; }}
  .c4-ext .c-stereo {{ font-size: 11px; color: #E2E8F0; font-weight: 700; margin-bottom: 3px; }}
  .c4-ext .c-desc {{ font-size: 12px; color: #F8FAFC; line-height: 1.24; }}

  /* Legend */
  .c4-legend {{
    border: 1.5px solid #94A3B8; border-radius: 7px; background: #F8FAFC; padding: 9px 11px;
  }}
  .c4-legend .leg-title {{
    font-size: 12.2px; font-weight: 800; color: #0F172A;
    border-bottom: 1px solid #CBD5E1; padding-bottom: 4px; margin-bottom: 6px;
  }}
  .leg-grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 5px 8px; }}
  .leg-row {{ display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #334155; }}
  .sw {{ width: 15px; height: 11px; border-radius: 3px; flex-shrink: 0; }}
  .sw-sync {{ width: 16px; height: 0; border-top: 2.8px solid #0B4F94; flex-shrink: 0; }}
  .sw-async {{ width: 16px; height: 0; border-top: 2.8px dashed #D97706; flex-shrink: 0; }}

  /* SVG Arrows & Labels */
  .rel-svg {{ position: absolute; top: 0; left: 0; width: 1980px; height: 1215px; pointer-events: none; z-index: 25; }}
  .rel-label {{
    position: absolute; background: #FFFFFF; border: 1.4px solid #94A3B8; color: #0F172A;
    font-size: 11.4px; font-weight: 700; padding: 2px 8px; border-radius: 5px; z-index: 30;
    white-space: nowrap; transform: translate(-50%, -50%); text-align: center; line-height: 1.16;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.10);
  }}
  .rel-label span {{ color: #08427B; font-weight: 800; }}
  .rel-label.amqp span {{ color: #B45309; }}
  .rel-label.teal span {{ color: #0F766E; }}
  .rel-label.mqtt span {{ color: #3730A3; }}
</style>
</head>
<body>
<div class="page" id="page">
  <div class="top-header">
    <div>
      <h1>C4 Model (Level 2: Container Diagram) — C.T Mart Smart Food Warehouse Management System (SFWMS)</h1>
    </div>
    <div class="badge-c4">C4 LEVEL 2 · CONTAINER</div>
  </div>

  <div class="persons-row">
    {persons_html}
  </div>

  <div class="main-area">
    <div class="system-boundary" id="sys-bound">
      <div class="c4-clients">
        {clients_html}
      </div>

      <div class="c4-gap-sm"></div>

      <div class="c4-gateway" id="gw">
        <div class="gw-left">
          {logos_html(["nginx"])}
          <div>
            <div class="c-name">Reverse Proxy / API Entry Point (Nginx)</div>
            <div class="c-stereo">[Reverse Proxy · Nginx on AWS EC2 · Port 80/443]</div>
          </div>
        </div>
        <div class="c-desc">
          Routes all 12 microservices, SPA/SSR &amp; WebSocket · Enforces TLS, CORS &amp; Rate-Limiting
        </div>
      </div>

      <div class="c4-gap-gw"></div>

      <div class="c4-svc-row" id="svc-row1">
        {"".join(
            f'''<div class="c4-svc kind-{s['kind']}" id="{s['id']}">
              <div class="svc-top"><div class="c-name">{s['name']}</div>{logos_html(s['logos'])}</div>
              <div class="c-stereo">[{s['tech']}]</div>
              <div class="c-desc">{s['desc']}</div>
              <div class="c-db">{s['db']}</div>
            </div>'''
            for s in SERVICES[:6]
        )}
      </div>

      <div class="c4-gap-rows"></div>

      <div class="c4-svc-row" id="svc-row2">
        {"".join(
            f'''<div class="c4-svc kind-{s['kind']}" id="{s['id']}">
              <div class="svc-top"><div class="c-name">{s['name']}</div>{logos_html(s['logos'])}</div>
              <div class="c-stereo">[{s['tech']}]</div>
              <div class="c-desc">{s['desc']}</div>
              <div class="c-db">{s['db']}</div>
            </div>'''
            for s in SERVICES[6:]
        )}
      </div>

      <div class="c4-gap-data"></div>

      <div class="c4-data-row" id="data-row">
        {data_html}
      </div>

      <div class="boundary-footer">C.T Mart SFWMS <span>[Software System Boundary — 23 Containers: 4 Client Apps · 1 Reverse Proxy · 12 Microservices · 6 Data &amp; Messaging]</span></div>
    </div>

    <div class="external-col">
      {externals_html}

      <div class="c4-legend">
        <div class="leg-title">C4 Notation &amp; Line Legend</div>
        <div class="leg-grid">
          <div class="leg-row"><span class="sw" style="background:#08427B;border:1.5px solid #06315C;border-radius:6px"></span>Person (Actor)</div>
          <div class="leg-row"><span class="sw" style="background:#1168BD;border:1.5px solid #0B4D8C"></span>Client / Reverse Proxy</div>
          <div class="leg-row"><span class="sw" style="background:#2563EB;border:1.5px solid #1D4ED8"></span>Core Domain (6)</div>
          <div class="leg-row"><span class="sw" style="background:#0D9488;border:1.5px solid #0F766E"></span>AI / Optim / BI (4)</div>
          <div class="leg-row"><span class="sw" style="background:#4F46E5;border:1.5px solid #3730A3"></span>IoT / Notify (2)</div>
          <div class="leg-row"><span class="sw" style="background:#1E4E8C;border:1.5px solid #13345E;border-radius:6px/3px"></span>DB / Message Queue</div>
          <div class="leg-row"><span class="sw" style="background:#64748B;border:1.5px solid #475569"></span>External System</div>
          <div class="leg-row"><span class="sw" style="background:#334155;border:1.5px solid #1E293B"></span>Edge Hardware</div>
          <div class="leg-row"><span class="sw-sync"></span>Sync (HTTP/SQL/S3)</div>
          <div class="leg-row"><span class="sw-async"></span>Async (AMQP/MQTT)</div>
        </div>
      </div>
    </div>
  </div>

  <svg class="rel-svg" id="rel-svg" viewBox="0 0 1980 1215" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="arr-slate" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#475569"/>
      </marker>
      <marker id="arr-navy" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#0B4F94"/>
      </marker>
      <marker id="arr-teal" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#0F766E"/>
      </marker>
      <marker id="arr-amber" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#D97706"/>
      </marker>
      <marker id="arr-indigo" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
        <path d="M 0 1 L 9.5 5 L 0 9 z" fill="#4338CA"/>
      </marker>
    </defs>
  </svg>
</div>

<script>
(function() {{
  const svg = document.getElementById('rel-svg');
  const page = document.getElementById('page');
  const pRect = page.getBoundingClientRect();

  const R = (id) => {{
    const r = document.getElementById(id).getBoundingClientRect();
    return {{
      l: r.left - pRect.left, r: r.right - pRect.left,
      t: r.top - pRect.top,   b: r.bottom - pRect.top,
      cx: (r.left + r.right) / 2 - pRect.left,
      cy: (r.top + r.bottom) / 2 - pRect.top,
      w: r.width, h: r.height
    }};
  }};

  const dot = (x, y, color='#0B4F94') => {{
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', x);
    c.setAttribute('cy', y);
    c.setAttribute('r', '3.6');
    c.setAttribute('fill', color);
    svg.appendChild(c);
  }};

  const ortho = (pts, color='#0B4F94', end='arr-navy', start=null, dashed=false, r=7) => {{
    let d = `M ${{pts[0][0]}} ${{pts[0][1]}}`;
    for (let i = 1; i < pts.length - 1; i++) {{
      const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
      const dx1 = cx - px, dy1 = cy - py, dx2 = nx - cx, dy2 = ny - cy;
      const len1 = Math.hypot(dx1, dy1), len2 = Math.hypot(dx2, dy2);
      const rad = Math.min(r, len1 / 2, len2 / 2);
      if (rad < 1) {{
        d += ` L ${{cx}} ${{cy}}`;
      }} else {{
        const x1 = cx - (dx1 / len1) * rad, y1 = cy - (dy1 / len1) * rad;
        const x2 = cx + (dx2 / len2) * rad, y2 = cy + (dy2 / len2) * rad;
        d += ` L ${{x1}} ${{y1}} Q ${{cx}} ${{cy}} ${{x2}} ${{y2}}`;
      }}
    }}
    const last = pts[pts.length - 1];
    d += ` L ${{last[0]}} ${{last[1]}}`;

    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    el.setAttribute('d', d);
    el.setAttribute('fill', 'none');
    el.setAttribute('stroke', color);
    el.setAttribute('stroke-width', '2.7');
    el.setAttribute('stroke-linecap', 'round');
    el.setAttribute('stroke-linejoin', 'round');
    if (dashed) el.setAttribute('stroke-dasharray', '8 5');
    if (end) el.setAttribute('marker-end', `url(#${{end}})`);
    if (start) el.setAttribute('marker-start', `url(#${{start}})`);
    svg.appendChild(el);
  }};

  const lbl = (x, y, html, cls='') => {{
    const d = document.createElement('div');
    d.className = 'rel-label ' + cls;
    d.style.left = x + 'px';
    d.style.top = y + 'px';
    d.innerHTML = html;
    page.appendChild(d);
  }};

  // 1. 4 Persons -> 4 Clients (direct 1:1 vertical, labels cleanly ABOVE top boundary border!)
  const p0=R('p0'), p1=R('p1'), p2=R('p2'), p3=R('p3');
  const c0=R('c0'), c1=R('c1'), c2=R('c2'), c3=R('c3');
  const sbTop = R('sys-bound').t;
  const yPC = (p0.b + sbTop) / 2;

  [[p0,c0],[p1,c1],[p2,c2],[p3,c3]].forEach(([p, c]) => {{
    ortho([[c.cx, p.b+1], [c.cx, c.t-3]], '#0B4F94', 'arr-navy');
    lbl(c.cx, yPC, '<span>[HTTPS]</span>');
  }});

  // 2. Clients -> Reverse Proxy (connected bus with junction dots)
  const gw = R('gw');
  const yCG = (c0.b + gw.t) / 2;
  [c0, c1, c2, c3].forEach(c => {{
    ortho([[c.cx, c.b+1], [c.cx, yCG]], '#0B4F94', null);
    dot(c.cx, yCG, '#0B4F94');
  }});
  ortho([[c0.cx, yCG], [c3.cx, yCG]], '#0B4F94', null);
  ortho([[gw.cx, yCG], [gw.cx, gw.t-3]], '#0B4F94', 'arr-navy');
  dot(gw.cx, yCG, '#0B4F94');
  lbl(gw.cx + 225, yCG, 'REST &amp; Real-Time <span>[HTTPS / WebSocket]</span>');

  // 3. Reverse Proxy -> All 12 Microservices (yBus1 extends ALL THE WAY to leftmost gutterX so ZERO floating ends!)
  const r1 = R('svc-row1'), r2 = R('svc-row2');
  const yBus1 = (gw.b + r1.t) / 2 + 4;
  const r1Ids = ['s-prod','s-wh','s-inv','s-inb','s-out','s-user'];
  const r2Ids = ['s-trn','s-rep','s-ai','s-ntf','s-iot','s-ord'];

  const xLeftMost = R(r1Ids[0]).l - 6;
  const xRightMost = R(r1Ids[5]).cx;

  ortho([[gw.cx, gw.b+1], [gw.cx, yBus1]], '#0B4F94', null);
  dot(gw.cx, yBus1, '#0B4F94');
  ortho([[xLeftMost, yBus1], [xRightMost, yBus1]], '#0B4F94', null);

  r1Ids.forEach(id => {{
    const s = R(id);
    ortho([[s.cx, yBus1], [s.cx, s.t-3]], '#0B4F94', 'arr-navy');
    dot(s.cx, yBus1, '#0B4F94');
  }});
  const yMidRows = (r1.b + r2.t) / 2;
  r2Ids.forEach((id, idx) => {{
    const s1 = R(r1Ids[idx]), s2 = R(id);
    const gutterX = s1.l - 6;
    dot(gutterX, yBus1, '#0B4F94');
    ortho([[gutterX, yBus1], [gutterX, yMidRows - 6], [s2.cx, yMidRows - 6], [s2.cx, s2.t-3]], '#0B4F94', 'arr-navy');
  }});
  lbl(gw.cx, yBus1 - 16, 'Routes all 12 services + JWT <span>[HTTP/1.1 · WebSocket]</span>');

  // 4. Data & Event Tracks below Row 2 (EVERY line originates from an actual service box, ZERO floating ends!)
  const dPg=R('d-pg'), dRedis=R('d-redis'), dRmq=R('d-rmq'), dMinio=R('d-minio'), dMqtt=R('d-mqtt'), dInflux=R('d-influx');
  const dRow = R('data-row');
  const yPgTrack    = r2.b + 25;
  const yRedisTrack = r2.b + 56;
  const yAmqpTrack  = r2.b + 87;
  const yObjTrack   = r2.b + 115;

  const sTrn=R('s-trn'), sRep=R('s-rep'), sAi=R('s-ai'), sNtf=R('s-ntf'), sIot=R('s-iot'), sOrd=R('s-ord');
  const sUser=R('s-user');

  // 4a. PostgreSQL (trn, rep, ord -> PG) — sTrn drops straight at dPg.cx so ZERO stub!
  ortho([[dPg.cx, sTrn.b+1], [dPg.cx, dRow.t-3]], '#0F766E', 'arr-teal');
  dot(dPg.cx, yPgTrack, '#0F766E');
  [sRep, sOrd].forEach(s => {{
    ortho([[s.cx - 34, s.b+1], [s.cx - 34, yPgTrack]], '#0F766E', null);
    dot(s.cx - 34, yPgTrack, '#0F766E');
  }});
  ortho([[dPg.cx, yPgTrack], [sOrd.cx - 34, yPgTrack]], '#0F766E', null);
  lbl(dPg.cx + 160, yPgTrack - 14, 'Each of 9 services accesses its own logical DB <span>[SQL]</span>', 'teal');

  // 4b. Redis Cache & Pub/Sub (ai, ntf <-> Redis)
  [sAi, sNtf].forEach(s => {{
    ortho([[s.cx - 12, s.b+1], [s.cx - 12, yRedisTrack]], '#0F766E', null);
    dot(s.cx - 12, yRedisTrack, '#0F766E');
  }});
  ortho([[dRedis.cx, yRedisTrack], [sNtf.cx - 12, yRedisTrack]], '#0F766E', null);
  ortho([[dRedis.cx, yRedisTrack], [dRedis.cx, dRow.t-3]], '#0F766E', 'arr-teal', 'arr-teal');
  dot(dRedis.cx, yRedisTrack, '#0F766E');
  lbl(dRedis.cx + 215, yRedisTrack - 13, 'ATP/AI Cache &amp; Alert Pub/Sub <span>[RESP]</span>', 'teal');

  // 4c. RabbitMQ Outbox Pub/Sub (ntf, iot, ord <-> RabbitMQ)
  [sNtf, sIot, sOrd].forEach(s => {{
    ortho([[s.cx + 24, s.b+1], [s.cx + 24, yAmqpTrack]], '#D97706', 'arr-amber', 'arr-amber', true);
    dot(s.cx + 24, yAmqpTrack, '#D97706');
  }});
  ortho([[dRmq.cx, yAmqpTrack], [sOrd.cx + 24, yAmqpTrack]], '#D97706', null, null, true);
  ortho([[dRmq.cx, yAmqpTrack], [dRmq.cx, dRow.t-3]], '#D97706', 'arr-amber', 'arr-amber', true);
  dot(dRmq.cx, yAmqpTrack, '#D97706');
  lbl(dRmq.cx + 165, yAmqpTrack - 13, 'Publish (ord, inv, out, iot) ↔ Consume (inv, inb, out, ntf) <span>[AMQP]</span>', 'amqp');

  // 4d. MinIO S3 (ord -> MinIO)
  ortho([[sOrd.cx - 8, sOrd.b+1], [sOrd.cx - 8, yObjTrack], [dMinio.cx, yObjTrack], [dMinio.cx, dRow.t-3]], '#0B4F94', 'arr-navy');
  lbl(dMinio.cx + 10, yObjTrack - 13, 'SKU, QC &amp; e-POD <span>[S3 API]</span>');

  // 4e. iot-service (Col 5) -> Mosquitto (Col 5, straight down!) & InfluxDB (Col 6, clean right branch!)
  ortho([[dMqtt.cx, sIot.b+1], [dMqtt.cx, dRow.t-3]], '#4338CA', 'arr-indigo', 'arr-indigo', true);
  lbl(dMqtt.cx + 46, yObjTrack - 13, '<span>[MQTT v3.1.1]</span>', 'mqtt');

  ortho([[sIot.cx + 38, sIot.b+1], [sIot.cx + 38, yObjTrack], [dInflux.cx, yObjTrack], [dInflux.cx, dRow.t-3]], '#0F766E', 'arr-teal');
  lbl(dInflux.cx + 12, yObjTrack - 13, '<span>[Line Protocol]</span>', 'teal');

  // 5. External Systems (ALL connected directly to their actual caller container — ZERO lines from empty boundary!)
  const sb = R('sys-bound');
  const eGoong=R('e-goong'), eEsms=R('e-esms'), eVnpay=R('e-vnpay'), eEmqx=R('e-emqx'), eEsp=R('e-esp32');
  const midX = (sb.r + eGoong.l) / 2;

  // Web Dashboard + Customer Web + Driver App -> Goong Maps (connects cleanly UP from c3.cy to eGoong.cy!)
  const yGoongBus = c0.t - 14;
  ortho([[c0.cx + 50, c0.t+1], [c0.cx + 50, yGoongBus], [sb.r+26, yGoongBus], [sb.r+26, eGoong.cy], [eGoong.l-3, eGoong.cy]], '#475569', 'arr-slate');
  ortho([[c1.cx + 50, c1.t+1], [c1.cx + 50, yGoongBus]], '#475569', null);
  dot(c1.cx + 50, yGoongBus, '#475569');
  ortho([[c3.r+2, c3.cy], [sb.r+26, c3.cy], [sb.r+26, eGoong.cy]], '#475569', null);
  dot(sb.r+26, eGoong.cy, '#475569');
  lbl(midX + 6, eGoong.cy - 22, 'Web &amp; Driver → Goong<br><span>[HTTPS REST]</span>');

  // user-service (Row 1 Col 6) <-> eSMS Gateway API (direct from sUser.r!)
  ortho([[sUser.r+2, sUser.cy], [sb.r+26, sUser.cy], [sb.r+26, eEsms.cy], [eEsms.l-3, eEsms.cy]], '#475569', 'arr-slate', 'arr-slate');
  lbl(midX + 6, eEsms.cy - 22, 'user-service ↔ eSMS<br><span>[HTTPS REST]</span>');

  // order-service (Row 2 Col 6) <-> VNPAY Sandbox (direct from sOrd.r!)
  ortho([[sOrd.r+2, sOrd.cy], [sb.r+26, sOrd.cy], [sb.r+26, eVnpay.cy], [eVnpay.l-3, eVnpay.cy]], '#475569', 'arr-slate', 'arr-slate');
  lbl(midX + 6, eVnpay.cy - 22, 'order-service ↔ IPN<br><span>[HTTPS]</span>');

  // Mosquitto <-> EMQX Cloud Bridge (direct from dMqtt bottom!)
  const yBridge = dRow.b + 16;
  ortho([[dMqtt.cx, dRow.b-2], [dMqtt.cx, yBridge], [sb.r+26, yBridge], [sb.r+26, eEmqx.cy], [eEmqx.l-3, eEmqx.cy]], '#4338CA', 'arr-indigo', 'arr-indigo', true);
  lbl(midX + 6, eEmqx.cy - 22, 'Mosquitto ↔ EMQX Bridge<br><span>[MQTT v3.1.1]</span>', 'mqtt');

  // EMQX <-> ESP32 Edge Node
  ortho([[eEmqx.cx, eEmqx.b+2], [eEmqx.cx, eEsp.t-3]], '#4338CA', 'arr-indigo', 'arr-indigo', true);
  lbl(eEmqx.cx + 76, (eEmqx.b + eEsp.t)/2, '<span>[MQTT / Wi-Fi]</span>', 'mqtt');
}})();
</script>
</body>
</html>
"""


def find_browser() -> str:
    for path in [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        shutil.which("msedge") or "",
        shutil.which("chrome") or "",
    ]:
        if path and os.path.exists(path):
            return path
    raise FileNotFoundError("Microsoft Edge or Google Chrome not found.")


def main():
    parser = argparse.ArgumentParser(description="Build slide-ready C4 Level 2 Container Diagram.")
    parser.add_argument("--out", default=str(DEFAULT_OUT_PNG), help="Output PNG path")
    parser.add_argument("--html", default=str(DEFAULT_OUT_HTML), help="Output HTML path")
    parser.add_argument("--scale", type=int, default=2, help="Device scale factor (2 = 3960x2540px)")
    args = parser.parse_args()

    out_png = Path(args.out).resolve()
    out_html = Path(args.html).resolve()
    out_png.parent.mkdir(parents=True, exist_ok=True)
    out_html.parent.mkdir(parents=True, exist_ok=True)

    out_html.write_text(build_html(), encoding="utf-8")
    print(f"[OK] Generated HTML: {out_html}")

    browser = find_browser()
    with tempfile.TemporaryDirectory(prefix="c4_def_") as tmpdir:
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            f"--user-data-dir={tmpdir}",
            f"--force-device-scale-factor={args.scale}",
            "--window-size=1980,1215",
            "--hide-scrollbars",
            f"--screenshot={out_png}",
            out_html.as_uri(),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0 or not out_png.exists():
            raise RuntimeError(f"Render PNG failed (exit {res.returncode}): {res.stderr}")

    print(f"[OK] Exported PNG ({out_png.stat().st_size:,} bytes): {out_png}")


if __name__ == "__main__":
    main()
