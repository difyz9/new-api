export const meta = {
  apiVersion: 1,
  key: "kie",
  name: "KIE AI",
  icon: "text",
  description: {
    en: "KIE.ai GPT Image 2 generation (text-to-image and image-to-image)",
    zh: "KIE.ai GPT Image 2 图片生成（文生图与图生图）",
  },
  version: "1.0.0",
  author: { name: "QuantumNous" },
  models: ["gpt-image-2-text-to-image", "gpt-image-2-image-to-image"],
  fetchMode: "per_task",
  baseUrl: "https://api.kie.ai",
  usageSchema: {
    // Successful output images. KIE's GPT Image 2 has no per-request output
    // count: every task generates exactly one image.
    image_count: {
      type: "number",
      unit: "count",
      unitLabel: { en: "image", zh: "张" },
      description: { en: "Image generation unit price", zh: "图片生成单价" },
    },
    // KIE prices each output resolution (1K / 2K / 4K) separately.
    resolution: {
      enum: ["1K", "2K", "4K"],
      enumLabels: {
        "1K": { en: "1K", zh: "1K" },
        "2K": { en: "2K", zh: "2K" },
        "4K": { en: "4K", zh: "4K" },
      },
      description: { en: "Output image resolution", zh: "输出图片分辨率" },
    },
  },
  usageExamples: [
    { label: "1K image", facts: { image_count: 1, resolution: "1K" } },
    { label: "2K image", facts: { image_count: 1, resolution: "2K" } },
    { label: "4K image", facts: { image_count: 1, resolution: "4K" } },
  ],
  protocols: ["openai_image"],
};

const RESOLUTIONS = ["1K", "2K", "4K"];
const MAX_INPUT_IMAGE_BYTES = 20971520;

function trimmed(value) {
  return String(value || "").trim();
}

// Common OpenAI gpt-image sizes mapped onto KIE's 1K/2K/4K resolution tiers.
const SIZE_RESOLUTIONS = {
  auto: "1K",
  "1024x1024": "1K",
  "1024x1536": "1K",
  "1536x1024": "1K",
  "2048x2048": "2K",
  "4096x4096": "4K",
};

function resolveResolution(req) {
  const resolution = trimmed(req.resolution).toUpperCase();
  if (RESOLUTIONS.includes(resolution)) return resolution;
  const size = trimmed(req.size).replace(/\s+/g, "").toLowerCase();
  if (SIZE_RESOLUTIONS[size]) return SIZE_RESOLUTIONS[size];
  return "1K";
}

// KIE reports the HTTP status 200 even on failure; the business status is the
// `code` member, where 200 means success.
function kieError(body) {
  const code = body && body.code;
  if (code !== undefined && code !== null && Number(code) !== 200) {
    return trimmed(body.msg) || "KIE error " + code;
  }
  return "";
}

// recordInfo responses carry the task payload under `data`.
function recordInfoData(body) {
  const value = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  return value.data && typeof value.data === "object" && !Array.isArray(value.data) ? value.data : value;
}

// resultUrls reads the generated image URLs from a recordInfo payload. The
// result arrives as `resultJson` (a JSON string) and, on newer accounts, also
// as the parsed `response.resultUrls` object.
function resultUrls(body) {
  const data = recordInfoData(body);
  const urls = [];
  const push = function (value) {
    if (typeof value === "string" && trimmed(value)) urls.push(trimmed(value));
  };
  if (data.response && typeof data.response === "object" && !Array.isArray(data.response)) {
    const list = data.response.resultUrls;
    if (Array.isArray(list)) list.forEach(push);
    if (urls.length) return urls;
  }
  if (typeof data.resultJson === "string" && trimmed(data.resultJson)) {
    try {
      const parsed = JSON.parse(data.resultJson);
      if (parsed && Array.isArray(parsed.resultUrls)) parsed.resultUrls.forEach(push);
    } catch (e) {
      // Ignore a malformed resultJson; a successful task with no readable
      // result is reported as a failure instead of billing for nothing.
    }
  }
  return urls;
}

export function buildSubmitRequest(ctx) {
  const req = ctx.requestBody || {};
  const body = { model: ctx.upstreamModel || req.model };
  if (req.input && typeof req.input === "object") body.input = req.input;
  return {
    url: ctx.baseUrl + "/api/v1/jobs/createTask",
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + ctx.apiKey },
    body: body,
  };
}

export function parseSubmitResponse(ctx, resp) {
  const body = resp.body || {};
  const error = kieError(body);
  if (error) throw new Error(error);
  const taskId = trimmed(body.data && body.data.taskId);
  if (!taskId) throw new Error("taskId is empty");
  return { taskId: taskId, taskData: body };
}

export function extractUsage(ctx) {
  const req = ctx.requestBody || {};
  const input = req.input || {};
  return { image_count: 1, resolution: input.resolution || "1K" };
}

export function extractUsageOnComplete(task, result, body) {
  const urls = resultUrls(body);
  // A zero count leaves the reserved request quantity in place.
  if (!urls.length) return {};
  return { image_count: urls.length };
}

export function buildQueryRequest(ctx) {
  return {
    url: ctx.baseUrl + "/api/v1/jobs/recordInfo?taskId=" + encodeURIComponent(ctx.taskId),
    method: "GET",
    headers: { Authorization: "Bearer " + ctx.apiKey },
  };
}

export function parseTaskResult(ctx, body) {
  const value = body || {};
  const error = kieError(value);
  if (error) return { status: "FAILURE", reason: error };
  const data = recordInfoData(value);
  const state = trimmed(data.state).toLowerCase();
  const statuses = {
    waiting: "QUEUED",
    queuing: "QUEUED",
    generating: "IN_PROGRESS",
    success: "SUCCESS",
    fail: "FAILURE",
  };
  const mapped = statuses[state];
  if (!mapped) return { status: "UNKNOWN", reason: "unrecognized state: " + String(data.state || "") };
  if (mapped === "SUCCESS") {
    const urls = resultUrls(value);
    if (!urls.length) return { status: "FAILURE", reason: "image task succeeded without any images" };
    return { status: "SUCCESS", url: urls[0] };
  }
  if (mapped === "FAILURE") {
    return { status: "FAILURE", reason: trimmed(data.failMsg) || trimmed(data.failCode) || "task failed" };
  }
  const progress = Number(data.progress);
  if (Number.isFinite(progress) && progress > 0) return { status: mapped, progress: progress + "%" };
  return { status: mapped };
}

export const protocols = {
  openai_image: {
    decodeRequest: function (ctx) {
      const model = trimmed(ctx.model);
      if (!model) throw new Error("model is required");
      let req = {};
      const uploads = [];
      if (ctx.body && ctx.body.kind === "json") {
        req = ctx.body.value;
        if (!req || typeof req !== "object" || Array.isArray(req)) throw new Error("request body must be an object");
      } else if (ctx.body && ctx.body.kind === "multipart") {
        const fields = ctx.body.fields || {};
        for (const name of Object.keys(fields)) {
          if (fields[name].length > 1) throw new Error(name + " must be provided once");
          req[name] = fields[name][0];
        }
        if (req.n !== undefined) req.n = Number(req.n);
        for (const file of ctx.body.files || []) {
          if (!/^image(\[\d*\])?$/.test(file.field)) throw new Error(file.field + " is not supported");
          const mimeType = trimmed(file.mimeType).toLowerCase();
          uploads.push({
            __fileRef: file.ref,
            encoding: "dataUrl",
            mimeType: /^image\/[a-z0-9.+-]+$/.test(mimeType) ? mimeType : "image/png",
            maxBytes: MAX_INPUT_IMAGE_BYTES,
          });
        }
      } else {
        throw new Error("JSON or multipart body required");
      }
      if (req.stream !== undefined && req.stream !== false) throw new Error("stream is not supported");
      if (req.response_format !== undefined && req.response_format !== "url" && req.response_format !== "b64_json")
        throw new Error("response_format must be url or b64_json");
      if (req.n !== undefined && req.n !== null && Number(req.n) !== 1)
        throw new Error("n must be 1; each KIE task generates exactly one image");
      const prompt = trimmed(req.prompt);
      if (!prompt) throw new Error("prompt is required");

      const images = [];
      for (const value of [].concat(
        req.image === undefined ? [] : req.image,
        req.image_url === undefined ? [] : req.image_url,
        req.input_urls === undefined ? [] : req.input_urls
      )) {
        if (typeof value === "string" && trimmed(value)) images.push(trimmed(value));
        else if (value && typeof value === "object" && !Array.isArray(value) && typeof value.url === "string" && trimmed(value.url))
          images.push(trimmed(value.url));
      }
      for (const upload of uploads) images.push(upload);

      const isEdit = ctx.operation === "edit";
      if (isEdit && !images.length) throw new Error("image is required");
      const action = isEdit || images.length ? "image_to_image" : "text_to_image";

      const input = { prompt: prompt, resolution: resolveResolution(req) };
      if (trimmed(req.aspect_ratio)) input.aspect_ratio = trimmed(req.aspect_ratio);
      if (trimmed(req.background)) input.background = trimmed(req.background);
      if (images.length) input.input_urls = images;

      return { kind: "submit", model: model, action: action, requestBody: { model: model, input: input } };
    },
    render: function (ctx, task) {
      const data = resultUrls((task && task.data) || {}).map(function (url) {
        return { url: url };
      });
      return { data: data };
    },
  },
};
