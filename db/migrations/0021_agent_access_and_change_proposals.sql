BEGIN;

-- Scoped, expiring credentials a workspace admin grants to an external LLM
-- agent. Only a SHA-256 hash of the secret is stored; the plaintext token is
-- shown once at creation. There is deliberately no "apply" scope: agents can
-- read and propose, and only a signed-in admin can apply a proposal.
CREATE TABLE agent_access_tokens (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  name               text NOT NULL CHECK (length(trim(name)) > 0),
  token_prefix       text NOT NULL,
  token_hash         text NOT NULL UNIQUE,
  scopes             text[] NOT NULL
                     CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['read','propose']::text[]),
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz,
  last_used_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_agent_access_tokens_workspace
  ON agent_access_tokens (workspace_id, created_at DESC);

-- A batch of changes an agent wants to make. Each operation stores the
-- validated input plus the before/after preview the admin reviewed, so the
-- approval applies exactly what was shown (and refuses if data drifted).
CREATE TABLE change_proposals (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id       uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  token_id           uuid REFERENCES agent_access_tokens(id) ON DELETE SET NULL,
  source_label       text NOT NULL,
  title              text NOT NULL CHECK (length(trim(title)) > 0),
  rationale          text,
  operations         jsonb NOT NULL CHECK (jsonb_typeof(operations) = 'array'),
  status             text NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','applied','rejected','failed','expired')),
  decided_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at         timestamptz,
  decision_note      text,
  error              text,
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_change_proposals_workspace
  ON change_proposals (workspace_id, status, created_at DESC);
CREATE INDEX idx_change_proposals_token
  ON change_proposals (token_id, created_at DESC);

COMMIT;
