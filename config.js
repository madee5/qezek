/* QEZEK runtime config.
   Empty supabaseUrl / supabaseAnonKey = demo mode (data stays in this browser).
   Fill both to switch every page to Supabase. The anon key is public by design;
   data is protected by Row Level Security in supabase/schema.sql. Never put the service_role key here. */
(function () {
  var onArtifact = /claude\.ai|claudeusercontent/.test(location.hostname);
  var ART = 'https://claude.ai/artifact/KEtMcsx49y1oXpVcad1mp1';
  window.QEZEK_CONFIG = {
    supabaseUrl: '',
    supabaseAnonKey: '',
    /* Individual shop link, {id} = immutable publicId (e.g. a8f2k9).
       On your own hosting (Cloudflare Pages / Vercel) links are built from the current domain:
       https://<домен>/shop/{id}  — routes come from _redirects / vercel.json. */
    shopUrl: onArtifact ? ART + '#{id}' : location.origin + '/shop/{id}',
    manageUrl: onArtifact ? ART + '#m-{token}' : location.origin + '/book.html#m-{token}'
  };
})();
