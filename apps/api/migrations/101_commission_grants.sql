-- Tables created by a role other than app_owner get no default grants; make the commission tables usable by the API role.
GRANT SELECT, INSERT, UPDATE, DELETE ON commission_entries, commission_payouts, commission_rules TO app_user;
