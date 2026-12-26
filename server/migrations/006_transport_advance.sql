-- update 22e: نقل وعتالة of a أمانة receipt is paid from the cash box the day the goods arrive and kept here
-- until تسكير deducts it from the farmer (the settlement credits this account back to 0).
INSERT OR IGNORE INTO accounts(code, name, kind, is_system) VALUES ('45000003', 'نقل وعتالة مدفوعة عن الأمانة', 'asset', 1);
