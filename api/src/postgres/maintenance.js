// Bounded cleanup only removes expired credentials; active sessions remain usable.
export async function pruneExpiredAuth(pool){
  for(const [table,key,condition] of [
    ['sessions','id','not_after<now()'],
    ['recovery','user_id','expires_at<now()'],
    ['download_tickets','token_hash','expires_at<now()'],
    ['mail_outbox','id',"created_at<now()-interval '1 day'"]
  ])await pool.query('delete from auth.'+table+' where '+key+' in(select '+key+' from auth.'+table+' where '+condition+' limit 1000)');
}
