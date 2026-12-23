import { verifyToken } from "../lib/auth.js";
import { revokeKey } from "../lib/apikey.js";

export default async function handler(req,res){
  if(req.method!=="DELETE")return res.status(405).json({error:"Method not allowed"});
  const auth=req.headers.authorization||"";
  const token=auth.startsWith("Bearer ")?auth.slice(7):null;
  const payload=verifyToken(token);
  if(!payload)return res.status(401).json({error:"Unauthorized"});

  const userId=payload.id||payload.userId||payload.email;
  const hash=req.query.id;
  if(!hash)return res.status(400).json({error:"id required"});

  const ok=await revokeKey(userId,hash);
  if(!ok)return res.status(404).json({error:"Key not found"});
  return res.status(200).json({ok:true});
}
