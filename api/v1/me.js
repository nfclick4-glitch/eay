import { Redis } from "@upstash/redis";
const kv = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});
import { verifyApiKey } from "../../lib/apikey.js";

export default async function handler(req,res){
  const auth=await verifyApiKey(req);
  if(auth.error)return res.status(401).json({error:auth.error});
  const balance=Number(await kv.get(`balance:${auth.userId}`)||0);
  const logs=await kv.lrange(`usage_log:${auth.userId}`,0,19)||[];
  return res.status(200).json({
    key:{prefix:auth.meta.prefix,label:auth.meta.label,active:auth.meta.active},
    balance,
    usage:logs.map(l=>{try{return JSON.parse(l)}catch{return l}})
  });
}
