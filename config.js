/* QEZEK runtime config.
   Empty supabaseUrl / supabaseAnonKey = demo mode (data stays in this browser).
   Fill both on your own hosting (Vercel/Netlify) to switch every page to Supabase.
   The anon key is public by design; data is protected by Row Level Security in supabase/schema.sql.
   Never put the service_role key here. */
window.QEZEK_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  /* Individual shop link. {id} = immutable publicId (e.g. a8f2k9).
     In the claude.ai artifact the link is the artifact URL + #id (index.html forwards it to the shop page).
     On your own domain (vercel.json rewrites /shop/* to book.html): 'https://qezek.kz/shop/{id}' */
  shopUrl: 'https://claude.ai/artifact/KEtMcsx49y1oXpVcad1mp1#{id}',
  /* Link for a client to cancel/reschedule. On your own domain: 'https://qezek.kz/book.html#m-{token}' */
  manageUrl: 'https://claude.ai/artifact/KEtMcsx49y1oXpVcad1mp1#m-{token}'
};
