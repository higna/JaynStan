ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;

UPDATE users u
SET role = 'staff', updated_at = now()
WHERE u.role = 'user'
  AND EXISTS (
    SELECT 1 FROM provider_applications a
    WHERE a.user_id = u.id AND a.status = 'approved'
  );

ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'staff', 'admin', 'superadmin'));
