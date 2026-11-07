// Read-only capture of the recovered implementations before integration.
const fs=require('fs'),path=require('path'),babel=require('@babel/core'),traverse=require('@babel/traverse').default,crypto=require('crypto');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const parse=s=>babel.parseSync(s,{babelrc:false,configFile:false,parserOpts:{plugins:['jsx']}});
function delays(source,name){const result=[];traverse(parse(source),{CallExpression(p){const c=p.node.callee,k=c.type==='Identifier'?c.name:c.object?.name==='gameTimers'?({timeout:'setTimeout',interval:'setInterval'}[c.property.name]):null;if(!['setTimeout','setInterval'].includes(k))return;if(name&&!p.findParent(q=>q.isFunctionDeclaration()&&q.node.id?.name===name))return;result.push(k+':'+source.slice(p.node.arguments[1].start,p.node.arguments[1].end));}});return result;}
const ios='/workspaces/vigilanza-ios-reale-test',android='/workspaces/vigilanza-android-reale-test';const source=fs.readFileSync(path.join(ios,'App.js'),'utf8');const root=parse(source).program.body.find(n=>n.type==='ExportDefaultDeclaration').declaration;
const fixture={sources:{ios,android},delays:{},multiplayer:{}};
for(const[file,name,base]of [['App.js','CctvChallengeGameScreen',android],['games/ScopaGame.js',null,ios],['games/BlockGame.js',null,android]])fixture.delays[file]=delays(fs.readFileSync(path.join(base,file),'utf8'),name);
for(const name of ['scopaOnline','briscolaOnline']){const n=root.body.body.find(n=>n.type==='IfStatement'&&n.test.type==='BinaryExpression'&&n.test.left.name==='screen'&&n.test.right.value===name);fixture.multiplayer[name]=hash(source.slice(n.start,n.end));}
fixture.multiplayer['games/GiocoColleghiScreen.js']=hash(fs.readFileSync(path.join(ios,'games/GiocoColleghiScreen.js')));
fs.writeFileSync('scripts/fixtures/recovery-protected.json',JSON.stringify(fixture,null,2)+'\n');
