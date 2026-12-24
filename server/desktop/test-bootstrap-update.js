const assert=require('assert'),fs=require('fs'),path=require('path'),os=require('os');
const B=require('./bootstrap');
const parent=fs.realpathSync(os.tmpdir());const root=fs.mkdtempSync(path.join(parent,'vt-update-check-'));
try{
 const source=path.join(root,'source'),home=path.join(root,'home');fs.mkdirSync(path.join(source,'vt'),{recursive:true});fs.writeFileSync(path.join(source,'vt','server.py'),'old code');
 let layout=B.layout(home,source,'1.0.0');fs.mkdirSync(path.dirname(layout.python),{recursive:true});fs.writeFileSync(layout.python,'test interpreter');fs.mkdirSync(path.dirname(layout.stamp),{recursive:true});
 fs.writeFileSync(layout.stamp,JSON.stringify({version:'1.0.0',done:true}));assert.equal(B.isReady(layout),false);
 fs.writeFileSync(layout.stamp,JSON.stringify({version:'1.0.0',done:true,source_hash:layout.sourceHash}));assert.equal(B.isReady(layout),true);
 fs.writeFileSync(path.join(source,'vt','server.py'),'updated code');layout=B.layout(home,source,'1.0.0');assert.equal(B.isReady(layout),false);
 // installed: the program is read whole once, after that one look at app.asar says it is the same one; another package is read again
 fs.writeFileSync(path.join(root,'app.asar'),'package one');layout=B.layout(home,source,'1.0.0');B.isReady(layout);
 fs.writeFileSync(layout.stamp,JSON.stringify({version:'1.0.0',done:true,source_hash:layout.sourceHash}));assert.equal(B.isReady(layout),true);assert.ok(JSON.parse(fs.readFileSync(layout.stamp,'utf8')).packed);
 layout=B.layout(home,source,'1.0.0');assert.equal(B.isReady(layout),true);assert.equal(layout.sourceHash,undefined,'the files are not read again');
 fs.writeFileSync(path.join(root,'app.asar'),'package number two');fs.writeFileSync(path.join(source,'vt','server.py'),'newer code');layout=B.layout(home,source,'1.0.0');assert.equal(B.isReady(layout),false);
 fs.rmSync(layout.python);fs.writeFileSync(layout.stamp,JSON.stringify({version:'1.0.0',done:true,packed:JSON.stringify(1)}));assert.equal(B.isReady(layout),false);
 // an update that brings newer renderer packages installs them; the old ones used to stay
 const r=path.join(root,'renderer'),pkg=path.join(r,'node_modules','gsap');fs.mkdirSync(pkg,{recursive:true});
 fs.writeFileSync(path.join(r,'package-lock.json'),JSON.stringify({packages:{'':{dependencies:{gsap:'^3'}},'node_modules/gsap':{version:'3.15.0'}}}));
 fs.writeFileSync(path.join(pkg,'package.json'),'{"version":"3.15.0"}');assert.equal(B.packagesCurrent(r),true);
 fs.writeFileSync(path.join(pkg,'package.json'),'{"version":"3.14.0"}');assert.equal(B.packagesCurrent(r),false);
 fs.rmSync(pkg,{recursive:true});assert.equal(B.packagesCurrent(r),false);
 console.log('Server bootstrap refreshes changed code even when the product version is unchanged.');
}finally{if(!path.resolve(root).startsWith(parent+path.sep))throw new Error('Unsafe test cleanup path');fs.rmSync(root,{recursive:true,force:true});}
