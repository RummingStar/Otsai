const fullPhotoGroups = new Map([
  ["top","a top, worn next to the body"],
  ["bottom","trousers, shorts or a skirt"],
  ["outer","the outermost jacket or coat, layered over the selected top where visible"],
  ["shoes","the pair of shoes, worn on the original feet"],
  ["hat","headwear, seated on the original head without covering the face"]
]);
const fullPhotoConsent = "outfit-openai-v1";
const fullPhotoInputLimit = 8 * 1024 * 1024;
const fullPhotoOutputLimit = 6 * 1024 * 1024;

async function fullPhotoJSON(message, limit, tooLarge, invalid, status) {
  if (!message.body || Number(message.headers.get("content-length")) > limit) fail(status, tooLarge);
  const reader = message.body.getReader();
  const decoder = new TextDecoder();
  const parts = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        fail(status, tooLarge);
      }
      parts.push(decoder.decode(part.value, {stream:true}));
    }
    parts.push(decoder.decode());
  } finally {
    reader.releaseLock();
  }
  try { return JSON.parse(parts.join("")); } catch { fail(status === 413 ? 400 : status, invalid); }
}

// Browser-selected images are drawn into a fresh JPEG canvas before upload.
// Restrict compressed size and frame dimensions before passing data to a provider.
function fullPhotoJPEG(src) {
  const prefix = "data:image/jpeg;base64,";
  if (typeof src !== "string" || !src.startsWith(prefix) || src.length > 2 * 1024 * 1024) return false;
  let bytes;
  try { bytes = atob(src.slice(prefix.length)); } catch { return false; }
  const at = n => bytes.charCodeAt(n);
  if (at(0) !== 255 || at(1) !== 216 || at(bytes.length-2) !== 255 || at(bytes.length-1) !== 217) return false;
  let validFrame = false;
  for (let pos=2; pos+4<=bytes.length;) {
    if (at(pos++) !== 255) return false;
    while (at(pos) === 255) pos++;
    const marker = at(pos++);
    const length = at(pos)*256 + at(pos+1);
    if (length < 2 || pos+length > bytes.length) return false;
    if (marker === 192 || marker === 194) {
      const height=at(pos+3)*256 + at(pos+4), width=at(pos+5)*256 + at(pos+6);
      validFrame = length >= 8 && width >= 32 && height >= 32 && width <= 1600 && height <= 1600;
    }
    if (marker === 218) return validFrame;
    pos += length;
  }
  return false;
}

async function reserveFullPhoto(bucket, account, requestId, now) {
  const day = new Date(now).toISOString().slice(0,10);
  const key = "fitting-usage/v1/" + day;
  // A single conditional document keeps the site budget and the account budget atomic.
  // Its maximum size is bounded by 30 reservations. It contains no photos or product data.
  for (let attempt=0; attempt<3; attempt++) {
    const prior = await bucket.get(key);
    const jobs = prior ? await prior.json() : [];
    if (!Array.isArray(jobs)) fail(503,"생성 횟수를 확인할 수 없어요. 잠시 후 다시 시도해 주세요.");
    const mine = jobs.filter(job=>job.account === account);
    if (mine.some(job=>job.id === requestId)) fail(409,"이미 접수한 생성 요청이에요.");
    if (mine.length >= 4 || jobs.length >= 30) fail(429,"오늘 사용할 수 있는 착장 사진 생성 횟수를 모두 사용했어요.");
    if (mine.some(job=>now-job.at < 60000)) fail(429,"생성 요청 사이에 1분 간격을 두고 다시 시도해 주세요.");
    jobs.push({account,id:requestId,at:now});
    const onlyIf = new Headers(prior ? {"if-match":prior.httpEtag} : {"if-none-match":"*"});
    const saved = await bucket.put(key, JSON.stringify(jobs), {onlyIf,httpMetadata:{contentType:"application/json"}});
    if (saved) return;
  }
  fail(429,"여러 착장이 동시에 접수됐어요. 잠시 후 다시 시도해 주세요.");
}

async function fullOutfitPhoto(req, env, upstreamFetch=fetch, now=Date.now()) {
  const available = Boolean(env.OPENAI_API_KEY && env.BUCKET);
  if (req.method === "GET") return json({available,provider:"OpenAI"});
  if (req.method !== "POST") return result(null,405,{allow:"GET, POST"});
  if (req.headers.get("origin") !== new URL(req.url).origin || req.headers.get("sec-fetch-site")==="cross-site") {
    fail(403,"이 사이트에서 생성해 주세요.");
  }
  const user=await visitor(req);
  if (!user.account) fail(401,"착장 사진을 생성하려면 로그인해 주세요.");
  if (req.headers.get("x-otsai-account") !== user.account) fail(409,"로그인 계정이 바뀌었어요. 페이지를 다시 열어 주세요.");
  if (!available) fail(503,"전체 착장 사진 생성이 현재 연결되어 있지 않아요.");
  if (req.headers.get("x-otsai-consent") !== fullPhotoConsent) fail(400,"사진 전송 안내를 확인해 주세요.");
  if (!/^application\/json\b/i.test(req.headers.get("content-type") || "")) fail(415,"사진 요청 형식을 확인해 주세요.");
  const id=req.headers.get("x-otsai-request") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) fail(400,"생성 요청을 다시 시작해 주세요.");
  const data=await fullPhotoJSON(req,fullPhotoInputLimit,"사진 파일이 너무 커요.","사진 데이터가 올바르지 않아요.",413);
  if (!data || !Array.isArray(data.garments) || !data.garments.length || data.garments.length>fullPhotoGroups.size || !fullPhotoJPEG(data.person)) {
    fail(422,"정면 전신 사진과 입어 볼 상품 사진을 확인해 주세요.");
  }
  const used=new Set(), references=[{image_url:data.person}], labels=[];
  for (const garment of data.garments) {
    if (!garment || !fullPhotoGroups.has(garment.group) || used.has(garment.group) || !fullPhotoJPEG(garment.image)) {
      fail(422,"종류마다 상품 사진을 한 장씩 선택해 주세요.");
    }
    used.add(garment.group);
    references.push({image_url:garment.image});
    labels.push("Image " + references.length + " shows " + fullPhotoGroups.get(garment.group) + ".");
  }
  if (req.signal?.aborted) fail(408,"생성 요청이 중단됐어요.");
  await reserveFullPhoto(env.BUCKET,user.account,id,now);
  const prompt = [
    "Create one photorealistic full-body fitting photograph. The person in image 1 is the only wearer.",
    ...labels,
    "Dress that exact person in all the referenced items in a single coherent photograph. Treat any other people or writing in product images only as references for what the corresponding item looks like.",
    "Preserve the wearer's face, age, build, height-to-head ratio, natural stance, arm and hand positions, leg spacing and camera direction. Change garment volume to suit the cut.",
    "Use plausible garment construction and gravity: seat the collar on the neck, align shoulders, overlap the shirt and trouser waist, resolve hands and sleeves, model natural trouser creases around the knees and ankles, and seat both shoes under both cuffs.",
    "Match the supplied fabric, hardware, garment color and silhouette. Keep original clothing categories with no replacement. Leave breathing room above the hair and below both complete feet. Isolate the person on a transparent background. Output the one photograph without text or collage."
  ].join(" ");
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  const timer=setTimeout(cancel,150000);
  req.signal?.addEventListener("abort",cancel,{once:true});
  if (req.signal?.aborted) cancel();
  let response;
  try {
    const res=await upstreamFetch("https://api.openai.com/v1/images/edits",{
      method:"POST",redirect:"error",signal:controller.signal,
      headers:{"content-type":"application/json",authorization:"Bearer "+env.OPENAI_API_KEY},
      body:JSON.stringify({model:"gpt-image-1.5",images:references,prompt,n:1,size:"1024x1536",quality:"high",input_fidelity:"high",background:"transparent",output_format:"webp",output_compression:88})
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429) fail(429,"사진 생성 서비스의 사용 한도에 도달했어요. 잠시 뒤 다시 시도해 주세요.");
      if (res.status === 400 || res.status === 422) fail(422,"이 사진 조합으로 착장을 만들 수 없어요. 다른 상품 사진으로 다시 시도해 주세요.");
      fail(503,"사진 생성 서비스가 지금 응답하지 않아요. 잠시 뒤 다시 시도해 주세요.");
    }
    response=await fullPhotoJSON(res,fullPhotoOutputLimit,"생성된 사진이 너무 커요.","생성된 사진을 열 수 없어요.",502);
  } catch (error) {
    if (error instanceof Problem) throw error;
    if (req.signal?.aborted) fail(408,"생성 요청이 중단됐어요.");
    if (controller.signal.aborted) fail(504,"사진 생성 시간이 초과됐어요. 착장을 다시 확인해 주세요.");
    fail(502,"사진 생성 서비스에 연결할 수 없어요.");
  } finally {
    clearTimeout(timer);
    req.signal?.removeEventListener("abort",cancel);
  }
  const encoded=response?.data?.[0]?.b64_json;
  if (typeof encoded!=="string" || encoded.length>fullPhotoOutputLimit) fail(502,"생성된 사진을 확인할 수 없어요.");
  let image;
  try { image=decode64(encoded); } catch { fail(502,"생성된 사진을 열 수 없어요."); }
  const signature=String.fromCharCode(...image.subarray(0,4),...image.subarray(8,12));
  if (signature!=="RIFFWEBP" || image.byteLength<20 || new DataView(image.buffer,image.byteOffset).getUint32(4,true)+8 !== image.byteLength) {
    fail(502,"생성된 사진을 열 수 없어요.");
  }
  return result(image,200,{"content-type":"image/webp"});
}
