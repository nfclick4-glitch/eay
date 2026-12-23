export function getGeminiConfig(){
  const key=process.env.GEMINI_API_KEY;
  const model=process.env.GEMINI_MODEL||"gemini-3.5-flash-lite";
  if(!key)throw new Error("GEMINI_API_KEY belum diset");
  return{key,model};
}

export async function streamGemini({messages,systemInstruction="",temperature=0.9,maxTokens=4000,onDelta,onFinish}){
  const{key,model}=getGeminiConfig();
  const userText=messages[messages.length-1]?.content||"";
  const history=messages.slice(0,-1);
  const contents=[];
  for(const h of history){
    if(h.role==="system")continue;
    contents.push({role:h.role==="assistant"?"model":"user",parts:[{text:String(h.content||"")}]});
  }
  contents.push({role:"user",parts:[{text:String(userText)}]});

  const body={
    systemInstruction:{parts:[{text:systemInstruction||""}]},
    contents,
    generationConfig:{temperature,maxOutputTokens:Math.min(maxTokens,8000)},
    safetySettings:[
      {category:"HARM_CATEGORY_DANGEROUS_CONTENT",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_HARASSMENT",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_HATE_SPEECH",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_SEXUALLY_EXPLICIT",threshold:"BLOCK_NONE"},
      {category:"HARM_CATEGORY_CIVIC_INTEGRITY",threshold:"BLOCK_NONE"}
    ]
  };

  const ctrl=new AbortController();
  const to=setTimeout(()=>{try{ctrl.abort()}catch{}},60000);

  const upstream=await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
    {
      method:"POST",
      headers:{"Content-Type":"application/json","x-goog-api-key":key},
      body:JSON.stringify(body),
      signal:ctrl.signal
    }
  );

  if(!upstream.ok||!upstream.body){
    clearTimeout(to);
    let detail="";
    try{detail=await upstream.text()}catch{}
    throw new Error(`Gemini ${upstream.status} ${detail.slice(0,200)}`);
  }

  clearTimeout(to);
  const reader=upstream.body.getReader();
  const decoder=new TextDecoder("utf-8");
  let buffer="",full="",gotAny=false;

  while(true){
    const{done,value}=await reader.read();
    if(done)break;
    buffer+=decoder.decode(value,{stream:true});
    let idx;
    while((idx=buffer.indexOf("\n"))!==-1){
      const line=buffer.slice(0,idx).trim();buffer=buffer.slice(idx+1);
      if(!line.startsWith("data:"))continue;
      const payload=line.slice(5).trim();
      if(!payload||payload==="[DONE]")continue;
      try{
        const j=JSON.parse(payload);
        const parts=j?.candidates?.[0]?.content?.parts||[];
        const text=parts.map(x=>x.text||"").join("");
        if(text){gotAny=true;full+=text;if(onDelta)onDelta(text)}
        const finish=j?.candidates?.[0]?.finishReason;
        if(finish&&onFinish)onFinish(finish);
      }catch{}
    }
  }

  if(!gotAny)throw new Error("Gemini empty stream");
  return{text:full,model};
}
