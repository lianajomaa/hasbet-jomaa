-- مقبوضات ومدفوعات: the cash box / bank / cheques account chosen in the opening dialog (رقم حساب الصندوق ...)
ALTER TABLE cash_vouchers ADD COLUMN counter_account_id INTEGER REFERENCES accounts(id);
