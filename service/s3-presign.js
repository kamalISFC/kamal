// s3-presign.js
const {
  S3Client,
  GetObjectCommand,
  HeadBucketCommand
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

async function getTempUrlFromS3Url(s3Url, expiresInSeconds = 900) {
  if (!s3Url || typeof s3Url !== "string") {
    throw new TypeError("s3Url must be a non-empty string");
  }

  function parseS3Url(urlStr) {
    if (urlStr.startsWith("s3://")) {
      const rest = urlStr.slice(5);
      const [bucket, ...keyParts] = rest.split("/");
      return { bucket, key: keyParts.join("/") };
    }

    let url;
    try {
      url = new URL(urlStr);
    } catch (e) {
      throw new Error("Invalid S3 URL");
    }

    const hostname = url.hostname;
    const pathname = url.pathname.replace(/^\/+/, "");

    // Virtual-hosted with region
    const vh = hostname.match(/^(.+)\.s3[.-]([a-z0-9-]+)\.amazonaws\.com$/);
    if (vh) return { bucket: vh[1], key: pathname, region: vh[2] };

    // Virtual-hosted without region
    const vhNoRegion = hostname.match(/^(.+)\.s3\.amazonaws\.com$/);
    if (vhNoRegion) return { bucket: vhNoRegion[1], key: pathname };

    // Path-style with region
    const ps = hostname.match(/^s3[.-]([a-z0-9-]+)\.amazonaws\.com$/);
    if (ps) {
      const [bucket, ...rest] = pathname.split("/");
      return { bucket, key: rest.join("/"), region: ps[1] };
    }

    // Old global endpoint: https://s3.amazonaws.com/bucket/key
    if (hostname === "s3.amazonaws.com") {
      const [bucket, ...rest] = pathname.split("/");
      return { bucket, key: rest.join("/") };
    }

    throw new Error("Could not parse S3 URL");
  }

  const { bucket, key, region: regionFromUrl } = parseS3Url(s3Url);
  let clientRegion =
    regionFromUrl ||
    process.env.S3_REGION ||
    process.env.AWS_REGION ||
    undefined;

  // Detect region automatically if missing
  const probeClient = new S3Client({ region: clientRegion || process.env.AWS_REGION });

  if (!clientRegion) {
    try {
      const res = await probeClient.send(new HeadBucketCommand({ Bucket: bucket }));
      clientRegion =
        res.$metadata.httpHeaders["x-amz-bucket-region"] || process.env.AWS_REGION;
    } catch (err) {
      throw new Error("Unable to detect S3 bucket region: " + err.message);
    }
  }

 // const s3Client = new S3Client({ region: clientRegion });
const s3Client = new S3Client({
    region: process.env.S3_REGION,
    credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
    }
});
  const cmd = new GetObjectCommand({
    Bucket: bucket,
    Key: decodeURIComponent(key), // important fix
  });

  return await getSignedUrl(s3Client, cmd, { expiresIn: expiresInSeconds });
}

module.exports = { getTempUrlFromS3Url };
