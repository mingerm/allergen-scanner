"""
알레르기 목록이랑 조회한 제품 저장 (sqlite3)
"""
import json
import sqlite3
from pathlib import Path

from app import config

TABLES = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    allergens TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS products (
    barcode TEXT PRIMARY KEY,
    name TEXT,
    report_number TEXT,
    ingredients TEXT,
    source TEXT  -- api 또는 ocr
);
"""


def connect():
    Path(config.DATABASE_PATH).parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(config.DATABASE_PATH)
    db.executescript(TABLES)
    return db


def get_allergens(uid):
    db = connect()
    row = db.execute("SELECT allergens FROM users WHERE id=?", (uid,)).fetchone()
    db.close()
    if row is None:
        return []
    return json.loads(row[0])


def save_allergens(uid, allergens):
    db = connect()
    db.execute("INSERT OR REPLACE INTO users VALUES (?, ?)", (uid, json.dumps(allergens, ensure_ascii=False)))
    db.commit()
    db.close()


def get_product(barcode):
    db = connect()
    row = db.execute("SELECT name, report_number, ingredients, source FROM products WHERE barcode=?",
                     (barcode,)).fetchone()
    db.close()
    if row is None:
        return None
    return {"barcode": barcode, "name": row[0], "report_number": row[1], "ingredients": row[2], "source": row[3]}


def save_product(product, source):
    db = connect()
    db.execute("INSERT OR REPLACE INTO products VALUES (?, ?, ?, ?, ?)",
               (product["barcode"], product.get("name", ""), product.get("report_number", ""),
                product["ingredients"], source))
    db.commit()
    db.close()
