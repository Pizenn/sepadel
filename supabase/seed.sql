-- Idempotent development seed for the existing Super Admin Auth identity.
-- This does not create an Auth user or change any password. Auth users must be
-- created through Supabase Auth Admin API / Dashboard, never from SQL seed data.
update public.profiles p
set full_name = coalesce(
      nullif(p.full_name, ''),
      nullif(u.raw_user_meta_data ->> 'full_name', ''),
      nullif(u.raw_user_meta_data ->> 'name', ''),
      'Super Admin'
    ),
    email = u.email,
    role = 'super_admin',
    is_active = true,
    approval_status = 'approved',
    approved_at = coalesce(p.approved_at, now())
from auth.users u
where u.id = p.id and p.role = 'super_admin';
