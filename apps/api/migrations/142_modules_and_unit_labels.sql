-- 1. Optional modules (Production, Staff and payroll, CRM, e-Invoice) can be switched off. Companies that already use one keep it on;
--    nothing is deleted either way, a hidden module only leaves the menu.
INSERT INTO team_company (team_id) SELECT id FROM teams ON CONFLICT DO NOTHING;
UPDATE team_company tc SET prefs = coalesce(tc.prefs, '{}'::jsonb) || jsonb_build_object('modules', jsonb_build_object(
  'production', EXISTS (SELECT 1 FROM boms x WHERE x.team_id = tc.team_id) OR EXISTS (SELECT 1 FROM job_works x WHERE x.team_id = tc.team_id) OR EXISTS (SELECT 1 FROM production_plans x WHERE x.team_id = tc.team_id),
  'staff', EXISTS (SELECT 1 FROM employees x WHERE x.team_id = tc.team_id),
  'crm', EXISTS (SELECT 1 FROM leads x WHERE x.team_id = tc.team_id),
  'eInvoice', EXISTS (SELECT 1 FROM einvoice_requests x WHERE x.team_id = tc.team_id)))
WHERE NOT (coalesce(tc.prefs, '{}'::jsonb) ? 'modules');

-- 2. Units that were added by hand without a note get the usual one, so the Units page is not full of dashes.
UPDATE units SET used_for = 'Fabric' WHERE coalesce(used_for, '') = '' AND lower(name) IN ('meter', 'metre');
UPDATE units SET converts_to = '1 m' WHERE coalesce(converts_to, '') = '' AND lower(name) IN ('meter', 'metre');
UPDATE units SET used_for = 'Ready-made, bundles' WHERE coalesce(used_for, '') = '' AND lower(name) IN ('piece', 'pcs', 'pc');
UPDATE units SET converts_to = '1 pc' WHERE coalesce(converts_to, '') = '' AND lower(name) IN ('piece', 'pcs', 'pc');
UPDATE units SET used_for = 'Sets and bundles' WHERE coalesce(used_for, '') = '' AND lower(name) IN ('set', 'bundle');
