const { S3Client, CreateBucketCommand, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

const BUCKET = 'foto';
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT || 'http://storage:8333',
  region: 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY,
  },
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

async function initBucket() {
  for (;;) {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: BUCKET }));
      return;
    } catch (err) {
      if (['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'].includes(err.name)) return;
      console.log('Menunggu storage:', err.name);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

const put = (key, body, type) =>
  s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: type }));
const get = (key) => s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));

module.exports = { initBucket, put, get };
