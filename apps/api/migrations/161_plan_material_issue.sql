-- Starting a production plan takes its raw material out of stock; the finished goods come in when it is Done.
ALTER TABLE production_plans ADD COLUMN issue_doc_id uuid, ADD FOREIGN KEY (team_id, issue_doc_id) REFERENCES stock_docs (team_id, id);
