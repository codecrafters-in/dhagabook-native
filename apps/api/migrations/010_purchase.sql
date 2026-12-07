-- S10: purchase bills and debit notes reuse the sales document tables (the party is a vendor, stock goes in).
ALTER TABLE sales_docs DROP CONSTRAINT sales_docs_kind_check;
ALTER TABLE sales_docs ADD CONSTRAINT sales_docs_kind_check CHECK (kind IN ('quotation','order','invoice','credit_note','bill','debit_note'));
ALTER TABLE stock_docs DROP CONSTRAINT stock_docs_kind_check;
ALTER TABLE stock_docs ADD CONSTRAINT stock_docs_kind_check CHECK (kind IN ('adjust','transfer','count','make','open','sale','return','purchase','purchase_return'));
