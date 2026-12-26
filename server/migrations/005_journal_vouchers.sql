-- سندات قيد (journal vouchers): header; the lines live in journal_lines (source 'jv')
CREATE TABLE IF NOT EXISTS journal_vouchers (
  id         INTEGER PRIMARY KEY,
  date       TEXT NOT NULL,
  doc_no     TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
