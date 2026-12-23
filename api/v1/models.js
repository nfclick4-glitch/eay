export default async function handler(req,res){
  const models=[
    {id:"xoxo-4.0e",object:"model",owned_by:"xoxo",description:"Default fast"},
    {id:"xoxo-4.0-pro",object:"model",owned_by:"xoxo",description:"Deep reasoning"},
    {id:"xoxo-4.0-fast",object:"model",owned_by:"xoxo",description:"Quick"}
  ];
  return res.status(200).json({object:"list",data:models});
}
