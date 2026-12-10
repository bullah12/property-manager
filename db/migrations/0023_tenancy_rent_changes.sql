BEGIN;

-- Rent history for a tenancy: each row is the rent that applies from
-- effective_from onwards (until the next row). Expected rent for a month
-- uses the row in force on that month's due date. Tenancies with no rows
-- keep using tenancies.rent_amount_cents for every month.
CREATE TABLE tenancy_rent_changes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  tenancy_id         uuid NOT NULL,
  effective_from     date NOT NULL,
  rent_amount_cents  integer NOT NULL CHECK (rent_amount_cents > 0),
  note               text,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_tenancy_rent_changes_tenancy
    FOREIGN KEY (tenancy_id, workspace_id) REFERENCES tenancies(id, workspace_id) ON DELETE CASCADE,
  CONSTRAINT uq_tenancy_rent_changes_date UNIQUE (tenancy_id, effective_from)
);

CREATE INDEX idx_tenancy_rent_changes_workspace
  ON tenancy_rent_changes (workspace_id, tenancy_id);

COMMIT;
