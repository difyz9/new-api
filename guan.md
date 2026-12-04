

https://kie.ai/gpt-image-2


curl --location 'https://api.kie.ai/api/v1/jobs/createTask' \
--header 'Authorization: Bearer <token>' \
--header 'Content-Type: application/json' \
--data '{
    "model": "gpt-image-2-text-to-image",
    "callBackUrl": "https://your-domain.com/api/callback",
    "input": {
        "prompt": "A cinematic night city poster with neon reflections on a rainy street.",
        "aspect_ratio": "auto"
    }
}'



curl --location 'https://api.kie.ai/api/v1/jobs/createTask' \
--header 'Authorization: Bearer <token>' \
--header 'Content-Type: application/json' \
--data '{
    "model": "gpt-image-2-5-flare-text-to-image",
    "callBackUrl": "https://your-domain.com/api/callback",
    "input": {
        "prompt": "A cinematic night city poster with neon reflections on a rainy street.",
        "aspect_ratio": "3:2",
        "resolution": "1K",
        "background": "transparent"
    }
}'




curl --location 'https://api.kie.ai/api/v1/jobs/createTask' \
--header 'Authorization: Bearer <token>' \
--header 'Content-Type: application/json' \
--data '{
    "model": "minimax-h3/text-to-image",
    "callBackUrl": "https://your-domain.com/api/callback",
    "input": {
        "prompt": "A cozy bookstore cafe on a rainy evening, warm lights glowing through the window, a ginger cat sleeping on a stack of books",
        "aspect_ratio": "16:9",
        "resolution": "2K",
        "output_format": "png"
    }
}'