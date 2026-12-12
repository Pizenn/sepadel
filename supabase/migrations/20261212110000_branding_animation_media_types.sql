-- Allow animated image and WebM assets in Branding Studio uploads.
update storage.buckets
set allowed_mime_types = array[
  'image/png', 'image/jpeg', 'image/gif', 'image/apng', 'image/webp', 'image/avif', 'image/svg+xml',
  'video/mp4', 'video/webm',
  'font/woff2', 'font/woff', 'font/ttf', 'font/otf', 'application/octet-stream'
]
where id = 'event-branding';
