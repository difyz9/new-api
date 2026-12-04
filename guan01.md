
 项目已经运行起来，KIE 也已经作为渠道接入（只差把 KIE 的真实密钥填进去）。                                  
                                                                                                            
 运行状态                                                                                                   
                                                                                                            
 ┌────────┬────────────────────────────────────────────────────────────┐                                    
 │ 项     │ 值                                                         │                                    
 ├────────┼────────────────────────────────────────────────────────────┤                                    
 │ 控制台 │ http://localhost:3001                                      │                                    
 ├────────┼────────────────────────────────────────────────────────────┤                                    
 │ 管理员 │ root / Kie-Admin-2026x（建议马上改）                       │                                    
 ├────────┼────────────────────────────────────────────────────────────┤                                    
 │ 数据库 │ SQLite data/new-api.db（首次启动自动建表并完成初始化向导） │                                    
 ├────────┼────────────────────────────────────────────────────────────┤                                    
 │ 前端   │ web/dist 已构建并被 Go embed 进二进制                      │                                    
 ├────────┼────────────────────────────────────────────────────────────┤                                    
 │ 进程   │ 二进制 /tmp/new-api-bin，由会话托管（服务名 new-api）      │                                    
 └────────┴────────────────────────────────────────────────────────────┘                                    
                                                                                                            
 端口用 3001：本机 3000 被 Langfuse 容器占用。/api/status、首页均返回 200，标题 New API。                   
                                                                                                            
 重启/重建：                                                                                                
                                                                                                            
 ```bash                                                                                                    
cd web && bun install --frozen-lockfile && bun run build && cd ..                                           
go build -o /tmp/new-api-bin .                                                                              
SQLITE_PATH=./data/new-api.db SESSION_SECRET=dev-local-secret-change-me PORT=3001 /tmp/new-api-bin          
 ```                                                                                                        
                                                                                                            
 本地 MySQL/Redis 未被使用；单机不需要 Redis。要多节点再设 SQL_DSN / REDIS_CONN_STRING。                    
                                                                                                            
 KIE 配置（已接入，需换真实 Key）                                                                           
                                                                                                            
 仓库自带 KIE 任务插件 plugins/tasks/kie/plugin.js，启动时被嵌入并注册（TASK_PLUGIN_ENABLED 默认 true，无需 
 改环境变量）。已通过 API 验证注册成功：GET /api/task_plugin_options 返回 key: "kie"，baseUrl:              
 "https://api.kie.ai"，模型 gpt-image-2-text-to-image、gpt-image-2-image-to-image。                         
                                                                                                            
 已创建的渠道（渠道页 #1）：                                                                                
                                                                                                            
 ```                                                                                                        
type=61 (Task Plugin)  name=KIE AI  base_url=https://api.kie.ai                                             
models=gpt-image-2-text-to-image,gpt-image-2-image-to-image                                                 
setting={"task_plugin_key":"kie"}  key=REPLACE_WITH_KIE_API_KEY                                             
 ```                                                                                                        
                                                                                                            
 要做的两步：                                                                                               
                                                                                                            
 1. 渠道 → 编辑 #1 → 密钥 填 KIE 控制台的 API Key（kie.ai 后台生成，Bearer token）。                        
 2. 模型价格 → 搜 gpt-image-2- → 两个模型分别配置用量表达式计费。插件声明的用量字段是 image_count（张）和枚 
    举 resolution（1K/2K/4K），界面里的按用量编辑会生成：                                                   
                                                                                                            
 ```                                                                                                        
u("image_count") * 0.04                      # 每张单价                                                     
u("resolution") == "2K" ? u("image_count") * 0.06 : u("image_count") * 0.04                                 
 ```                                                                                                        
                                                                                                            
 不改价格也能跑通（自用模式不拦截），但正式对外计费必须配。                                                 
                                                                                                            
 等价的手工 API（想重建渠道时用）：                                                                         
                                                                                                            
 ```bash                                                                                                    
curl -X POST http://localhost:3001/api/channel/ \                                                           
  -H "Authorization: Bearer <登录 access_token>" -H 'Content-Type: application/json' \                      
  -d '{"mode":"single","channel":{"type":61,"name":"KIE AI","key":"<KIE_API_KEY>",                          
       "models":"gpt-image-2-text-to-image,gpt-image-2-image-to-image",                                     
       "group":"default","status":1,"setting":"{\"task_plugin_key\":\"kie\"}"}}'                            
 ```                                                                                                        
                                                                                                            
 渠道类型在界面上叫「任务插件」，选中后才有插件下拉，选 KIE AI。                                            
                                                                                                            
 客户端调用                                                                                                 
                                                                                                            
 已建无限额度令牌：sk-219bj6wT80YnlqtRDvd6ok1JdIsc9GtVXhBETe9afOKW29Ao（key 页可轮换）。                    
                                                                                                            
 ```bash                                                                                                    
# 文生图（网关自动轮询 KIE recordInfo，同步返回图片 URL）                                                   
curl http://localhost:3001/v1/images/generations \                                                          
  -H "Authorization: Bearer sk-219bj6wT80YnlqtRDvd6ok1JdIsc9GtVXhBETe9afOKW29Ao" \                          
  -H 'Content-Type: application/json' \                                                                     
  -d '{"model":"gpt-image-2-text-to-image","prompt":"cinematic night city poster","n":1,"size":"2048x2048"}'
                                                                                                            
# 图生图：multipart，文件字段名必须是 image 或 image[N]                                                     
curl http://localhost:3001/v1/images/generations \                                                          
  -H "Authorization: Bearer sk-..." \                                                                       
  -F model=gpt-image-2-image-to-image -F prompt="turn into oil painting" -F image=@in.png                   
 ```                                                                                                        
                                                                                                            
 映射规则：size → 分辨率（1024x1024/1536x1024→1K，2048x2048→2K，4096x4096→4K，缺省 1K）；n 必须为 1（KIE 每 
 个任务一张图）；stream 不支持。                                                                            
                                                                                                            
 验证证据                                                                                                   
                                                                                                            
 用占位密钥实际打了一次 /v1/images/generations：                                                            
                                                                                                            
 ```                                                                                                        
HTTP 502 {"error":{"code":"plugin_submit_response_failed",                                                  
"message":"plugin kie@1.0.0 hook parseSubmitResponse failed: Error: Unauthorized – Authentication failed... 
at parseSubmitResponse (kie.js:125:20)"}}                                                                   
 ```                                                                                                        
                                                                                                            
 说明选渠道 → 插件解码 → 请求 https://api.kie.ai/api/v1/jobs/createTask 全链路已通，仅上游因假 Key 拒绝；换 
 成真实 Key 即可出图。                                                                                      

                                                                               🔀 KIE: 运行项目并配置KIE中转
 π > ◒ DeepSeek V4 Flash > 📁 ~/opt/guan/new-api > ⑂ main ?2 > $0.04 ↓ ▶───8%───────────────────────┃────1M─
╰─ KIE 的 key 我已经填到渠道 1 里了，帮我测一下能不能正常出图                                               


