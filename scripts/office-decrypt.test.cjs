// Office Standard Encryption（AES-128 ECB＋SHA-1）解密純函式測試：用 Node crypto 依規格加密一份假檔，再用 profit.js 的 officeStdDecrypt 解開。
// 另可用 OC_SAMPLE（真實加密檔）＋ OC_PASSWORD 驗證；沒給就只驗解析與「錯誤密碼會被擋」。
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert');
const src=fs.readFileSync(path.join(__dirname,'..','js','profit.js'),'utf8');
const m=src.match(/\/\/ ═══ OFFCRYPTO-STD-PURE-BEGIN ═══[\s\S]*?\/\/ ═══ OFFCRYPTO-STD-PURE-END ═══/);
assert(m,'找不到 OFFCRYPTO-STD-PURE 區段');
const lib=new Function(m[0]+'\n;return {officeStdDecrypt,_ocSha1,_ocAesEcbDecrypt,_ocStdKey,_ocStdParseInfo};')();
// 1) SHA1 對照 Node
for(const n of [0,1,3,55,56,63,64,65,119,1000]){ const b=crypto.randomBytes(n); assert.deepStrictEqual(Buffer.from(lib._ocSha1(new Uint8Array(b))),crypto.createHash('sha1').update(b).digest(),'sha1 len '+n); }
// 2) AES-128 ECB 解密對照 Node
{ const k=crypto.randomBytes(16), pt=crypto.randomBytes(16*50); const c=crypto.createCipheriv('aes-128-ecb',k,null); c.setAutoPadding(false); const ct=Buffer.concat([c.update(pt),c.final()]);
  assert.deepStrictEqual(Buffer.from(lib._ocAesEcbDecrypt(new Uint8Array(k),new Uint8Array(ct))),pt,'aes'); }
// 3) 依規格造一份加密包（EncryptionInfo＋EncryptedPackage）再解
function enc(password,plain){
  const salt=crypto.randomBytes(16);
  let h=crypto.createHash('sha1').update(Buffer.concat([salt,Buffer.from(password,'utf16le')])).digest();
  for(let i=0;i<50000;i++){ const ib=Buffer.alloc(4); ib.writeUInt32LE(i); h=crypto.createHash('sha1').update(Buffer.concat([ib,h])).digest(); }
  const fin=crypto.createHash('sha1').update(Buffer.concat([h,Buffer.alloc(4)])).digest();
  const x1=Buffer.alloc(64,0x36), x2=Buffer.alloc(64,0x5C); for(let i=0;i<20;i++){ x1[i]^=fin[i]; x2[i]^=fin[i]; }
  const key=Buffer.concat([crypto.createHash('sha1').update(x1).digest(),crypto.createHash('sha1').update(x2).digest()]).slice(0,16);
  const ecb=d=>{ const c=crypto.createCipheriv('aes-128-ecb',key,null); c.setAutoPadding(false); return Buffer.concat([c.update(d),c.final()]); };
  const verifier=crypto.randomBytes(16), vh=crypto.createHash('sha1').update(verifier).digest();
  const hdr=Buffer.alloc(32); hdr.writeUInt32LE(0x24,0); hdr.writeUInt32LE(0,4); hdr.writeUInt32LE(0x660E,8); hdr.writeUInt32LE(0x8004,12); hdr.writeUInt32LE(128,16); hdr.writeUInt32LE(0x18,20);
  const csp=Buffer.from('Microsoft Enhanced RSA and AES Cryptographic Provider (Prototype)\0','utf16le'); const header=Buffer.concat([hdr,csp]);
  const ver=Buffer.alloc(4+16+16+4+32); ver.writeUInt32LE(16,0); salt.copy(ver,4); ecb(verifier).copy(ver,20); ver.writeUInt32LE(20,36); ecb(Buffer.concat([vh,Buffer.alloc(12)])).copy(ver,40);
  const top=Buffer.alloc(12); top.writeUInt16LE(3,0); top.writeUInt16LE(2,2); top.writeUInt32LE(0x24,4); top.writeUInt32LE(header.length,8);
  const padded=Buffer.concat([plain,Buffer.alloc((16-plain.length%16)%16)]); const sz=Buffer.alloc(8); sz.writeUInt32LE(plain.length,0);
  return { ei:new Uint8Array(Buffer.concat([top,header,ver])), pkg:new Uint8Array(Buffer.concat([sz,ecb(padded)])) };
}
const plain=Buffer.concat([Buffer.from([0x50,0x4B,3,4]),crypto.randomBytes(1000)]);
const e=enc('測試密碼ABC',plain);
let r=lib.officeStdDecrypt(e.ei,e.pkg,'測試密碼ABC'); assert(r.ok,'正確密碼應成功'); assert.deepStrictEqual(Buffer.from(r.data),plain);
r=lib.officeStdDecrypt(e.ei,e.pkg,'錯的'); assert(!r.ok && r.why==='bad-password','錯誤密碼應被擋');
// 不支援的格式（Agile 4.4）
{ const bad=new Uint8Array(e.ei); bad[0]=4; bad[2]=4; assert.strictEqual(lib.officeStdDecrypt(bad,e.pkg,'x').why,'unsupported'); }
console.log('合成檔：解密、錯誤密碼、不支援格式 ✓');
// 4) 真實樣本（選用）
if(process.env.OC_SAMPLE){
  const vm=require('vm'),ctx={};ctx.self=ctx;ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync(process.env.XLSX_JS||path.join(__dirname,'..','node_modules','xlsx','dist','xlsx.full.min.js'),'utf8'),ctx);
  const cfb=ctx.XLSX.CFB.read(fs.readFileSync(process.env.OC_SAMPLE),{type:'buffer'});
  const ei=new Uint8Array(ctx.XLSX.CFB.find(cfb,'EncryptionInfo').content), pkg=new Uint8Array(ctx.XLSX.CFB.find(cfb,'EncryptedPackage').content);
  assert(lib._ocStdParseInfo(ei).ok,'真實樣本應解析成 Standard AES-128/SHA-1');
  const bad=lib.officeStdDecrypt(ei,pkg,'不可能是密碼'); assert(!bad.ok && bad.why==='bad-password');
  console.log('真實樣本：格式解析 ✓、錯誤密碼被擋 ✓');
  if(process.env.OC_PASSWORD){ const g=lib.officeStdDecrypt(ei,pkg,process.env.OC_PASSWORD); assert(g.ok,'真實密碼解不開'); console.log('真實樣本：密碼解密 ✓，大小',g.data.length); }
}
console.log('全部通過');
