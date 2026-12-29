# Runs the planner in a browser against a pretend Google. Needs: pip install playwright
import json,re,subprocess,time,datetime,urllib.parse as U
from playwright.sync_api import sync_playwright
import os,sys,tempfile
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));OUT=tempfile.mkdtemp()
srv=subprocess.Popen(['python3','-m','http.server','8123','-d',ROOT],stdout=-3,stderr=-3);time.sleep(1)
B='http://localhost:8123/';SY=datetime.timezone(datetime.timedelta(hours=11))
now=datetime.datetime.now(SY);T=lambda d,h,m=0:(now+datetime.timedelta(days=d)).replace(hour=h,minute=m,second=0,microsecond=0).isoformat()
D=lambda d:(now+datetime.timedelta(days=d)).date().isoformat()
G={'ev1':{'id':'ev1','status':'confirmed','summary':'<b>Shift</b>','htmlLink':'https://calendar.google.com/x','start':{'dateTime':T(1,9)},'end':{'dateTime':T(1,11)}},
'ev2':{'id':'ev2','status':'confirmed','summary':'Holiday','start':{'date':D(1)},'end':{'date':D(2)}},
'ev3':{'id':'ev3','status':'confirmed','summary':'Late gig','start':{'dateTime':T(1,22)},'end':{'dateTime':T(2,7)}},
'ev4':{'id':'ev4','status':'confirmed','summary':'Nope','attendees':[{'self':True,'responseStatus':'declined'}],'start':{'dateTime':T(1,12)},'end':{'dateTime':T(1,13)}}}
seen=[];BAD=[False];log=[];auth=[];ME=['me'];FX={};F={};N=[0];DRIVE=[True]
def drive(r):
    q=r.request;m=q.method;H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'}
    if m=='OPTIONS':return r.fulfill(status=204,headers=H)
    J=lambda o,s=200:r.fulfill(status=s,headers=H,content_type='application/json',body=o if isinstance(o,str) else json.dumps(o))
    if not DRIVE[0]:return J({},403)
    F=globals()['F'] if q.headers['authorization']=='Bearer me' else FX
    p=U.urlparse(q.url);i=p.path.split('/files')[1].strip('/');N[0]+=1
    if m=='GET':return J(F[i]['body']) if i else J({'files':[{k:f[k] for k in('id','name','modifiedTime')} for f in F.values()]})
    if m=='DELETE':del F[i];return r.fulfill(status=204,headers=H)
    if m=='POST':
        a,b=[x.split('\r\n\r\n',1)[1].rsplit('\r\n',1)[0] for x in q.post_data.split('--late-start-')[1:3]];a=json.loads(a);assert a['parents']==['appDataFolder'];i='f%d'%N[0];F[i]={'id':i,'name':a['name'],'body':b}
    else:F[i]['body']=q.post_data
    F[i]['modifiedTime']=str(N[0]);J({'id':i,'modifiedTime':F[i]['modifiedTime']})
def api(r):
    q=r.request;m=q.method
    H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'}
    if m=='OPTIONS':return r.fulfill(status=204,headers=H)
    J=lambda o,s=200:r.fulfill(status=s,headers=H,content_type='application/json',body=json.dumps(o))
    if q.headers['authorization']!='Bearer me':return J({'summary':'x','items':[]})
    if 'calendarList' in q.url:return J({'items':[{'id':'me@example.com','summary':'me','primary':True},{'id':'hol#x@group','summary':'Holidays'},{'id':'team@group','summary':'Team <i>'}]})
    if '/calendars/primary/' not in q.url:
        c=U.unquote(q.url.split('/calendars/')[1].split('/')[0]);seen.append((m,c))
        if BAD[0]:return J({},500)
        return J({'summary':c,'items':[{'id':'t1','iCalUID':'t1@g','status':'confirmed','summary':'Team sync','start':{'dateTime':T(1,13)},'end':{'dateTime':T(1,14)}},dict(G['ev1'],id='ev1'),{'id':'dp6161','status':'confirmed','summary':'Lookalike','start':{'dateTime':T(1,18)},'end':{'dateTime':T(1,19)}}] if c.startswith('team') else []})
    i=q.url.split('?')[0].split('/events')[1].strip('/')
    if m=='GET' and 'timeMin' in q.url and dict(U.parse_qsl(U.urlparse(q.url).query))['timeMin'][:10]<(datetime.datetime.now()-datetime.timedelta(days=60)).isoformat()[:10]:return J({'items':[{'id':'old1','iCalUID':'old1','status':'confirmed','summary':'<b>Shift</b>','start':{'dateTime':T(-10,9)},'end':{'dateTime':T(-10,10)}}]})
    if m=='GET':return J({'summary':'me@example.com','items':list(G.values())})
    log.append((m,i or json.loads(q.post_data)['id']))
    if m=='POST':
        o=json.loads(q.post_data)
        if o['id'] in G:return J({},409)
        G[o['id']]=o;return J(o)
    if m=='PATCH':G[i].update(json.loads(q.post_data));return J(G[i])
    G[i]['status']='cancelled';r.fulfill(status=204,headers=H)
def info(r):
    H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
    if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=H)
    a=r.request.headers['authorization'][7:];r.fulfill(status=200,headers=H,content_type='application/json',body=json.dumps({'sub':'u-'+a,'email':a+'@example.com','name':'Mei <Lin>' if a=='me' else 'Other Person','given_name':'Mei' if a=='me' else 'Other'}))
def login(r):
    q=dict(U.parse_qsl(U.urlparse(r.request.url).query));auth.append(q)
    r.fulfill(status=302,headers={'Location':q['redirect_uri']+'#'+U.urlencode({'access_token':ME[0],'expires_in':3600,'scope':q['scope'],'state':q['state'],**({'id_token':'idt-'+ME[0]} if 'id_token' in q['response_type'] else {})})})
bad=0
def ok(n,c):
    global bad
    bad+=not c;print('pass' if c else 'FAIL',n)
ours=lambda:{k:v for k,v in G.items() if k.startswith('dp') and v['status']!='cancelled'}
with sync_playwright() as p:
    b=p.chromium.launch()
    def ctx():
        c=b.new_context(viewport={'width':1100,'height':900},timezone_id='Australia/Sydney')
        c.route(re.compile('googleapis.com/calendar'),api);c.route(re.compile('googleapis.com/(upload/)?drive'),drive);c.route(re.compile('accounts.google.com'),login)
        c.route(re.compile('open.spotify.com'),lambda r:r.fulfill(content_type='text/html',body='<body style=background:#246>player'));c.route(re.compile('openidconnect'),info);c.route(re.compile('oauth2.googleapis.com/revoke'),lambda r:r.fulfill(status=200,body=''));c.route('**/config.js',lambda r:r.fulfill(content_type='text/javascript',body="window.GOOGLE_CLIENT_ID='x'"))
        g=c.new_page();g.on('pageerror',lambda e:ok('page error '+str(e),False));return c,g
    S0=lambda pg:pg.evaluate("JSON.parse(localStorage['late-start-v1:u-me'])")
    c,g=ctx();g.goto(B);g.wait_for_timeout(500)
    txt=lambda:[re.sub(r'\s*(\d\d:)',r'\1',x,count=1) for x in g.locator('.b').all_text_contents()]
    ok('nothing shows before sign-in',g.is_visible('#enter') and g.is_hidden('#app') and g.locator('.b').count()==0);g.screenshot(path=OUT+'/gate.png')
    g.evaluate("localStorage.setItem('late-start-v1',JSON.stringify({days:{},todos:[{id:'old1',n:'My own errand',m:30}],habits:[],goals:[],money:[],care:[],mem:[],water:{},mood:{},sleep:{},careDone:{},focus:{},energy:{},allday:{},gdone:{},grown:0,sample:false,set:{clock:'24',view:'sky'}}))")
    g.click('#enter');g.wait_for_timeout(1800);ok('tour greets by Google name','Hi Mei' in g.inner_text('#t-box'));g.click('[data-t=skip]');g.wait_for_timeout(1800)
    ok('earlier planner kept by the account',S0(g)['todos'][0]['n']=='My own errand' and not g.evaluate("localStorage['late-start-v1']"));ok('escaped account name','Mei <Lin>' in (g.click('#me') or g.inner_text('#dlg')));g.screenshot(path=OUT+'/me.png');g.click('#dlg [data-a=close]')
    ok('returned and synced','Synced' in g.inner_text('#sync'));ok('token gone from address','#' not in g.url);ok('nothing pushed',not log)
    g.click('[data-a=next]');g.wait_for_timeout(200);t=' '.join(txt());print(t)
    ok('google event shown, escaped','<b>Shift</b>09:00 to 11:00' in t);ok('declined hidden','Nope' not in t);ok('all day','Holiday' in g.inner_text('#ad'));ok('overnight','22:00 to 00:00' in t)
    g.screenshot(path=OUT+'/g.png',full_page=True)
    g.fill('#q','Dentist tomorrow 4pm');g.click('#add .go');g.wait_for_timeout(2500)
    o=list(ours().values());ok('fixed plan pushed',len(o)==1 and o[0]['summary']=='Dentist' and o[0]['start']['dateTime']==(datetime.datetime.fromisoformat(T(1,16)).astimezone(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')))
    k=o[0]['id'];g.wait_for_timeout(4000);ok('no repeat writes',len(log)==1)
    G[k]['start']={'dateTime':T(1,17)};G[k]['end']={'dateTime':T(1,18)};g.click('#sync');g.wait_for_timeout(800);ok('google edit pulled',any('Dentist17:00' in x for x in txt()))
    g.click('.b:has-text("Dentist")');g.fill('#e-n','Dentist 2');g.click('#dlg .go');g.wait_for_timeout(2500);ok('local edit pushed',G[k]['summary']=='Dentist 2')
    g.click('.b:has-text("Dentist")');g.click('[data-a=bdel]');g.wait_for_timeout(2500);ok('local delete pushed',G[k]['status']=='cancelled')
    g.click('[data-a=undo]');g.wait_for_timeout(2500);ok('undo restores in google',G[k]['status']=='confirmed')
    c2,h=ctx();h.goto(B);h.click('#enter');h.wait_for_timeout(1800);ok('no tour twice',h.locator('#t-box').count()==0);h.click('[data-a=next]');ok('second device gets it','Dentist 2' in ' '.join(h.locator('.b').all_text_contents()));c2.close()
    G[k]['status']='cancelled';g.click('#sync');g.wait_for_timeout(800);ok('google delete pulled','Dentist' not in ' '.join(txt()))
    g.click('.b:has-text("Shift")');ok('google event read only',g.locator('#e-n').count()==0);g.click('#dlg [data-a=close]')
    ok('google events untouched',all(m!='DELETE' or i==k for m,i in log) and G['ev1']['status']=='confirmed')
    ok('only own events written',all(i.startswith('dp') for m,i in log))
    # other calendars
    g.click('[data-a=tod]');ok('offers other calendars','2 more calendars' in g.inner_text('#main'));ok('nothing read before choosing',not seen);g.click('[data-a=calpick]');g.check('.cals input[value="team@group"]');g.click('#dlg .go');g.wait_for_timeout(1500);g.click('[data-a=next]')
    t=' '.join(txt());ok('ticked calendar shows',t.count('Team sync')==1 and 'Lookalike' in t);ok('shared event shown once',t.count('Shift')==1);ok('only the ticked one read, never written',{c for m,c in seen}=={'team@group'} and {m for m,c in seen}=={'GET'})
    g.click('.b:has-text("Team sync")');ok('names its calendar, read only','Team <i>' in g.inner_text('#dlg') and g.locator('#e-n').count()==0);g.click('#dlg [data-a=close]')
    BAD[0]=True;g.click('#sync');g.wait_for_timeout(1200);ok('unreachable calendar keeps last copy','Team sync' in ' '.join(txt()) and 'Synced' in g.inner_text('#sync'));BAD[0]=False
    # two devices
    S=lambda pg:pg.evaluate("JSON.parse(localStorage['late-start-v1:u-me'])")
    go=lambda pg:(pg.click('nav [data-v=home]'),pg.click('#sync'),pg.wait_for_timeout(2200))
    def add(pg,v,x):pg.click(f'nav [data-v={v.replace("todos","todo")}]');pg.fill(f'#f-{v}',x);pg.click('#main form .go')
    add(g,'habits','Stretch');g.click('[data-a=habit] >> nth=6');add(g,'money','Lunch 14.50');add(g,'goals','Run 50 km')
    g.click('nav [data-v=home]');g.click('[data-a=water][data-n="1"]');g.click('[data-a=settings]');g.fill('#g-name','Kim');g.click('#dlg .go');go(g)
    c3,h=ctx();h.goto(B);h.click('#enter');h.wait_for_timeout(2500);a,b2=S(g),S(h)
    core=lambda s:json.dumps([sorted(s[l],key=lambda o:o['id']) for l in('todos','habits','goals','money','care','mem')]+[s['set'],{k:v for k,v in s['water'].items() if v},s['grown']],sort_keys=True)
    if core(a)!=core(b2):print(core(a));print(core(b2))
    ok('new device gets everything',core(a)==core(b2) and b2['set']['name']=='Kim' and len(b2['money'])==1);ok('calendar choice follows to new device',b2['cals'].get('team@group')==1);ok('no sample leaked',not b2['sample'] and len(b2['todos'])==1)
    c.set_offline(True);add(g,'todos','from phone 20m');c3.set_offline(True);add(h,'todos','from laptop');h.click('nav [data-v=money]');h.click('[data-a=del]');c.set_offline(False);c3.set_offline(False)
    go(g);go(h);go(g);a,b2=S(g),S(h);ok('offline edits on both merge',core(a)==core(b2) and len(a['todos'])==3);ok('delete reaches other device',a['money']==[])
    g.click('nav [data-v=todo]');g.click('[data-a=tdone] >> nth=0');h.click('nav [data-v=todo]');h.click('[data-a=tdone] >> nth=2');go(g);go(h);go(g);a,b2=S(g),S(h);ok('growth adds up',a['grown']==b2['grown']==3)
    g.click('nav [data-v=home]');g.click('[data-a=next]');g.fill('#q','Haircut tomorrow 2pm');g.click('#add .go');g.wait_for_timeout(3000);go(h);h.click('[data-a=next]')
    ok('plan on both, once in google',' '.join(h.locator('.b').all_text_contents()).count('Haircut')==1 and sum(e.get('summary')=='Haircut' and e['status']!='cancelled' for e in G.values())==1)
    h.click('.b:has-text("Haircut")');h.click('[data-a=bdel]');h.wait_for_timeout(3000);go(g);ok('plan delete everywhere','Haircut' not in ' '.join(g.locator('.b').all_text_contents()) and not any(e.get('summary')=='Haircut' and e['status']!='cancelled' for e in G.values()))
    go(g);go(h);go(g);w=len(log);u={i:f['modifiedTime'] for i,f in F.items()};go(g);go(h);ok('settles, no write loop',len(log)==w and u=={i:f['modifiedTime'] for i,f in F.items()});ok('one file per device',len(F)==3)
    g.click('nav [data-v=todo]');g.fill('#f-todos','half typed');g.evaluate("document.querySelector('nav [data-v=todo]').click()");ok('typing survives redraw',g.input_value('#f-todos')=='half typed');g.fill('#f-todos','');g.click('nav [data-v=home]')
    g.fill('#f-dump','Gym every mon wed fri 7am\nbuy flowers\nStretch neck every day');g.click('.dump .go');ok('brain dump sorted',g.inner_text('#toast span')=='1 planned, 1 to-do, 1 habit');g.wait_for_timeout(3500);go(g);go(h)
    gy=lambda pg:pg.evaluate("Object.entries(JSON.parse(localStorage['late-start-v1:u-me']).days).flatMap(([k,L])=>L.filter(b=>b.n.startsWith('Gym')).map(b=>k+' '+b.s+' '+b.n)).sort().join()")
    ev=lambda:sum(e.get('summary','').startswith('Gym') and e['status']!='cancelled' for e in G.values())
    n0=len(gy(g).split(','));ok('repeat same on both, once each in google',gy(g)==gy(h) and n0==ev() and n0>=6)
    g.click('nav [data-v=week]');g.click('[data-a=wk][data-n="7"]');x=g.locator('.wb:has-text("Gym")').first;x.scroll_into_view_if_needed();bx=x.bounding_box();cl=g.locator('#week .col').nth(1).bounding_box()
    g.mouse.move(bx['x']+10,bx['y']+10);g.mouse.down();g.mouse.move(cl['x']+20,bx['y']+60,steps=5);g.mouse.move(cl['x']+20,bx['y']+98,steps=3);g.mouse.up();ok('week drag',g.inner_text('#toast span')=='Gym moved to Tuesday, 09:00');g.wait_for_timeout(3500);go(g);go(h);go(g)
    ok('moved repeat syncs, no duplicate',gy(g)==gy(h) and ' 540 Gym' in gy(g) and len(gy(g).split(','))==n0==ev())
    h.click('nav [data-v=week]');h.locator('.wb:has-text("Gym")').first.click();h.click('[data-a=bdel]');h.wait_for_timeout(3500);go(h);go(g);go(h);ok('one repeat deleted everywhere, stays gone',gy(g)==gy(h) and len(gy(g).split(','))==n0-1==ev())
    g.click('nav [data-v=week]');g.locator('.wb:has-text("Gym")').first.click();g.fill('#e-n','Gym class');g.check('#e-all');g.click('#dlg .go');g.wait_for_timeout(3500);go(g);go(h);go(g);ok('rename every repeat',gy(g)==gy(h) and gy(g).count('Gym class')==n0-1-(1 if ' 540 Gym,' in gy(g)+',' else 0) and ev()==n0-1)
    g.click('nav [data-v=week]');g.locator('.wb:has-text("Gym class")').first.click();g.click('[data-a=rdel]');g.wait_for_timeout(3500);go(g);go(h);go(g);ok('delete all repeats',gy(g)==gy(h)=='' and ev()==0)
    g.fill('#top-0','Call the bank');g.press('#top-0','Enter');g.click('[data-a=pages][data-n="5"]');g.click('nav [data-v=year]');g.fill('#f-word','Steady');g.press('#f-word','Enter');g.evaluate("(()=>{const e=document.getElementById('w-Fun');e.value=2;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))})()");ok('wheel finds lowest','Fun is lowest' in g.inner_text('#low'))
    g.click('nav [data-v=notes]');g.fill('#f-notes','Packing');g.click('#main form .go');g.click('[data-a=note]');g.fill('#n-t','Socks');g.click('#dlg .go');g.click('nav [data-v=habits]');g.fill('#f-streaks','No sugar');g.click('form[data-l=streaks] .go');go(g);go(h);a,b2=S(g),S(h);ok('new features sync',all(a[k]==b2[k] for k in('top','pages','word','wheel','notes','streaks','skip','repeats')) and a['notes'][0]['t']=='Socks')
    ev_=lambda js:g.evaluate(js)
    g.click('nav [data-v=todo]');g.fill('#f-todos','Pay fine today');g.click('#main form .go');ev_("(()=>{const s=JSON.parse(localStorage['late-start-v1:u-me']);const y=new Date();y.setDate(y.getDate()-2);const k=y.getFullYear()+'-'+String(y.getMonth()+1).padStart(2,'0')+'-'+String(y.getDate()).padStart(2,'0');s.todos.find(t=>t.n=='Pay fine').due=k;const h=s.habits[0];h.d={};for(let i=9;i>=1;i--){if(i==2)continue;const d=new Date();d.setDate(d.getDate()-i);h.d[d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')]=true}localStorage['late-start-v1:u-me']=JSON.stringify(s)})()");g.reload();g.wait_for_timeout(2500)
    g.click('nav [data-v=todo]');ok('late to-do found','Late' in g.inner_text('#main') and '1 late' in g.inner_text('nav'));g.click('[data-a=tmove]');ok('late moved to today','due today' in g.inner_text('#main') and 'late' not in g.inner_text('nav em'))
    g.click('nav [data-v=habits]');ok('rest pass saves streak','8 days' in g.inner_text('.wk:nth-child(2)') and g.locator('.wk .rest').count()==1)
    g.click('nav [data-v=goals]');g.fill('#f-goals','Stretch 40 times');g.click('#main form .go');g.locator('[data-a=gedit]').last.click();g.select_option('#g-h',index=1);g.click('#dlg .go');ok('goal fills from habit','8 of 40' in g.inner_text('#main'))
    g.click('nav [data-v=week]');g.click('[data-a=review]');g.click('.foot .go');g.fill('#r-words','Good week');g.click('.foot .go');g.click('.foot .go');g.fill('#r-0','Ship it');g.click('.foot .go');ok('review reaches the end','Ship it' in g.inner_text('.review'));g.click('[data-a=closew]')
    go(g);go(h);a,b2=S(g),S(h);ok('review syncs',a['words']==b2['words'] and a['weekTop']==b2['weekTop'] and a['closed']==b2['closed'] and len(a['words'])==1)
    g.fill('#q','Walk today 11am 30m');g.click('#add .go');g.evaluate("document.getElementById('sky').scrollLeft=300");x=g.locator('.b:has-text("Walk") .hz').bounding_box();y=x['x']+10;g.mouse.move(y,x['y']+6);g.mouse.down();g.mouse.move(y+60,x['y']+6,steps=4);g.mouse.up();ok('resize by dragging',re.match(r'Walk now ends at 1[12]:\d\d',g.inner_text('#toast span')));g.wait_for_timeout(500);g.click('.b:has-text("Walk")');g.click('[data-a=bdel]')
    go(g);go(h);go(g);w=len(log);go(g);go(h);ok('still settles',len(log)==w)
    # Ting's list
    g.click('nav [data-v=home]');g.click('[data-a=tod]') if g.locator('[data-a=tod]').count() else None;g.fill('#q','Module 7 today 9pm');g.click('#add .go');g.click('[data-v=list]');P='.pl:has-text("Module 7") '
    g.click(P+'.what');g.fill('#e-t','page 42\n<b>x</b>');g.click('#dlg .go');g.click(P+'.part');ok('partly done with notes',g.locator('.pl.half:has-text("Module 7")').count()==1 and 'page 42' not in g.inner_text('#plan'));go(g);go(h);z=[b for L in S(h)['days'].values() for b in L if b['n']=='Module 7'];ok('notes and partly sync',len(z)==1 and z[0]['note'].startswith('page 42') and z[0]['part']==1)
    g.click(P+'.tick');ok('done greys out',g.locator('.pl.done:has-text("Module 7")').count()==1 and 'done' in g.inner_text('#toast'));g.click(P+'.tick');ok('can be undone',g.locator('.pl.done:has-text("Module 7")').count()==0)
    g.click('[data-a=settings]');g.check('[name=scheme][value=sakura]',force=True);g.select_option('#g-clock','12');g.fill('#g-wake','06:30');g.click('#dlg .go');ok('scheme, clock and wake goal',g.evaluate("document.documentElement.dataset.scheme")=='sakura' and '9pm' in g.inner_text(P) and '6:30am' in g.inner_text('.wakeup'));go(g);go(h);ok('settings follow to other device',S(h)['set']['scheme']=='sakura' and S(h)['set']['clock']=='12')
    g.click('nav [data-v=focus]');g.fill('#p-work','37');g.press('#p-work','Tab');ok('custom timer length',g.inner_text('#clock')=='37:00');g.fill('#p-rest','7');g.press('#p-rest','Tab');g.click('[data-a=flip]');ok('custom break length',g.inner_text('#clock')=='07:00')
    g.click('nav [data-v=home]');g.click('[data-a=next]');g.click('.pl:has-text("Shift") .what');g.fill('#e-t','bring boots');g.check('[name=st][value=part]',force=True);g.click('#dlg .go');g.click('#sync');g.wait_for_timeout(1500);ok('notes stay on google events',g.locator('.pl.half:has-text("Shift")').count()==1 and list(S(g)['gnote'].values())==['bring boots'])
    # music
    g.click('#music .m-add');g.fill('#mu','https://example.com/x');g.click('#dlg .go');ok('wrong link refused',g.is_visible('#mu'));g.fill('#mu','https://open.spotify.com/intl-au/playlist/37i9dQZF1DWWQRwui0ExPn?si=abc"><b>');g.click('#dlg .go');src=lambda pg:pg.get_attribute('#music iframe','src')
    ok('player added',src(g)=='https://open.spotify.com/embed/playlist/37i9dQZF1DWWQRwui0ExPn?utm_source=generator');g.evaluate("window.keep=document.querySelector('#music iframe')");[g.click(f'nav [data-v={v}]') for v in('week','focus','home')];go(g);ok('same player across pages and syncs',g.evaluate("window.keep===document.querySelector('#music iframe')"));go(h);ok('playlist follows to other device',src(h)==src(g))
    # flowers
    g.click('nav [data-v=home]');cards=lambda pg:pg.inner_text('.wd[data-w=plant]');grown=lambda:S0(g)['grown'];f0=grown()
    ok('starts as a sunflower','Sunflower' in cards(g));g.click('[data-a=flowers]');ok('ten to choose from',g.locator('.flw button').count()==10 and 'nothing resets overnight' in g.inner_text('#dlg'));g.click('[data-n=cherry]');ok('chosen, growth kept','Cherry blossom' in cards(g) and grown()==f0)
    left=24-f0%24;nm=lambda i:'petal '+'abcdefghijklmnopqrstuvwxyz'[i]*3
    for i in range(left):g.fill('#q',nm(i));g.press('#q','Enter')
    g.click('nav [data-v=todo]')
    for i in range(left):g.click(f'[data-a=tdone][aria-label="{nm(i)} done" i]')
    g.wait_for_timeout(200);ok('told when it blooms','cherry blossom bloomed' in g.inner_text('#toast'));g.click('nav [data-v=home]');ok('joins the garden, asks what next','Your cherry blossom is in the garden' in cards(g) and 'Pick what to grow next' in cards(g) and g.locator('.garden svg').count()==(f0+left)//24)
    g.click('[data-a=flowers]');g.click('[data-n=lily]');go(g);go(h);h.click('nav [data-v=home]');ok('flowers sync','Lily of the valley' in cards(h) and h.locator('.garden svg').count()==(f0+left)//24)
    # classes
    g.click('nav [data-v=classes]');ok('asks which are classes','Choose my classes' in g.inner_text('#main'));g.click('[data-a=clspick]');g.wait_for_selector('.cls');g.check('.cls input[value="n:%3Cb%3EShift%3C%2Fb%3E"]');g.click('#dlg .go');g.wait_for_timeout(300)
    g.click('[data-a=clsby][data-v=class]');ok('earlier lesson found',g.locator('.les').count()>=1);g.locator('.les button').last.click();g.fill('#l-t','Did <b>osmosis</b>\nHomework p40');g.click('#dlg .go');ok('lesson note saved','Did <b>osmosis</b>' in g.inner_text('.lesl') and list(S0(g)['gnote'].values()).count('Did <b>osmosis</b>\nHomework p40')==1)
    g.click('nav [data-v=home]')
    if g.locator('[data-a=tod]').count():g.click('[data-a=tod]')
    g.click('[data-a=next]');g.click('[data-a=dayview][data-v=list]');g.click('#plan .what:has-text("Shift")');g.fill('#e-t','Tomorrow note');g.click('#dlg .go');g.click('nav [data-v=classes]');g.click('[data-a=clsby][data-v=week]');ok('day note shows in classes','Tomorrow note' in g.inner_text('#main'));g.click('nav [data-v=home]')
    g.click('[data-a=find]') if g.locator('[data-a=find]').count() else g.click('#tools [aria-label=Search]');g.fill('#s-q','osmosis');ok('search finds lesson notes','Class notes' in g.inner_text('#s-r'));g.click('#dlg [data-a=close]')
    go(g);go(h);ok('lesson notes sync','Tomorrow note' in str(S0(h)['gnote']) and len(S0(h)['lessons'])==2 and S0(h)['classes']=={'n:%3Cb%3EShift%3C%2Fb%3E':1})
    # widgets
    ids=lambda pg:pg.evaluate("[...document.querySelectorAll('.wd')].map(e=>e.dataset.w).join()");was=ids(g);g.click('.arr-go');g.evaluate("scrollTo(0,0)");p1=g.locator('.wd[data-w=mood] .grab');p1.scroll_into_view_if_needed();b1=p1.bounding_box();b0=g.locator('.wd[data-w=water]').bounding_box();g.mouse.move(b1['x']+20,b1['y']+15);g.mouse.down();g.mouse.move(b1['x']+20,b1['y']-20,steps=3);g.mouse.move(b0['x']+60,b0['y']+30,steps=6);g.mouse.up()
    n1=ids(g).split(',');ok('widget dragged',n1.index('mood')==n1.index('water')-1 and sorted(n1)==sorted(was.split(',')));g.click('[data-a=whide][data-i=streaks]');g.click('[data-a=wsize][data-i=water]');g.focus('.wd[data-w=en] .grab');g.keyboard.press('ArrowDown');ok('moved by keyboard',ids(g).startswith('day,en'));g.click('.arr-top .go');ok('hidden, resized, usable',"streaks" not in ids(g) and g.get_attribute('.wd[data-w=water]','style')=='--w:3' and g.locator('[inert]').count()==0);go(g);go(h);ok('layout syncs',ids(h)==ids(g))
    g.click('.arr-go');[g.click(f'[data-a=whide][data-i={x}]') for x in('en','board','three','dump')];g.click('.arr-top .go');g.click('[data-a=next]');g.click('[data-a=prev]');ok('works with widgets hidden',g.locator('#plan').count()==1 and g.locator('#en').count()==0);g.click('.arr-go');g.click('[data-a=arrreset]');g.click('.arr-top .go');ok('reset',ids(g)==was and S(g)['set']['layout']=='')
    # ask Claude
    c.grant_permissions(['clipboard-read','clipboard-write'],origin=B.rstrip('/'));g.click('#tools [data-a=ask]');g.fill('#ask-t','plan <b>bio</b>');g.click('[data-a=askplan]');g.wait_for_selector('#ask-r');cp=g.evaluate('navigator.clipboard.readText()');ok('prompt has the request and the week','plan <b>bio</b>' in cp and 'Already planned' in cp and g.get_attribute('a.btn','href')=='https://claude.ai/new')
    g.fill('#ask-r','```\n- Bio recap tomorrow 4pm 45m\n2. Buy highlighters\n```');g.click('#dlg .go');z=[(b['s'],b['d']) for L in S(g)['days'].values() for b in L if b['n']=='Bio recap'];ok('plan added',z==[(960,45)] and any(x['n']=='Buy highlighters' for x in S(g)['todos']) and g.inner_text('#toast span')=='2 added from Claude');g.click('[data-a=undo]')
    # wake-up goal for one day
    g.click('.wakeup .what');g.fill('#wk-t','05:15');g.click('#dlg .go');ok('own wake-up time for one day','5:15am' in g.inner_text('.wakeup') and 'usually 6:30am' in g.inner_text('.wakeup') and S(g)['set']['wake']=='06:30');g.click('[data-a=next]');ok('other days keep the usual','6:30am' in g.inner_text('.wakeup'));go(g);go(h);ok('one-day wake time syncs',list(S(h)['wakeOn'].values())==['05:15']);g.click('[data-a=prev]');g.click('.wakeup .what');g.click('[data-a=wakeusual]');ok('back to usual','6:30am' in g.inner_text('.wakeup') and S(g)['wakeOn']=={})
    # one task waits for another
    dy=lambda pg,n:[(k,b) for k,L in S(pg)['days'].items() for b in L if b['n']==n]
    def plan(x):g.fill('#q',x);g.click('#add .go')
    for x in('Alpha','Beta','Gamma'):plan({'Alpha':'Alpha tomorrow 1pm 60m','Beta':'Beta tomorrow 2pm 30m','Gamma':'Gamma tomorrow 3pm 30m'}[x])
    row=lambda n:f'.pl:has-text("{n}") >> nth=0'
    def link(n,to):
        g.locator('.pl .what',has_text=n).first.click();v=g.locator('#e-after option',has_text=to);ok(f'{n} can wait for {to}',v.count()==1);g.select_option('#e-after',v.get_attribute('value'));g.click('#dlg .go')
    link('Beta','Alpha');link('Gamma','Beta');pl=lambda n:g.locator('.pl').filter(has=g.locator('.what',has_text=re.compile('^'+n)))
    ok('locked and says why','after Alpha' in pl('Beta').inner_text() and 'wait' in pl('Beta').get_attribute('class'));pl('Beta').locator('.tick').click();ok('cannot tick early',g.inner_text('#toast')=='Finish Alpha first' and not dy(g,'Beta')[0][1].get('done'))
    pl('Alpha').locator('.what').click();ok('no circles offered',g.locator('#e-after option',has_text='Beta').count()==0 and g.locator('#e-after option',has_text='Gamma').count()==0)
    g.fill('#e-s','16:00');g.click('#dlg .go');A_,B_,C_=[dy(g,n)[0][1] for n in('Alpha','Beta','Gamma')];ok('moving the first pushes the chain',A_['s']==960 and B_['s']>=1020 and C_['s']>=B_['s']+30);ok('no overlaps',B_['s']+B_['d']<=C_['s'])
    pl('Beta').locator('.what').click();g.fill('#e-s','09:00');g.click('#dlg .go');ok('cannot be planned before it',dy(g,'Beta')[0][1]['s']>=1020 and 'has to come after Alpha' in g.inner_text('#toast'))
    for n in('Alpha','Beta','Gamma'):
        pl(n).locator('.what').click();g.uncheck('#e-f');g.click('#dlg .go')
    en=lambda v:g.evaluate("v=>{const e=document.getElementById('energy');e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}",v)
    was=[(k,b['s']) for n in('Alpha','Beta','Gamma') for k,b in dy(g,n)];en(15);a_=[dy(g,n)[0] for n in('Alpha','Beta','Gamma')];ok('low energy keeps the order',all((a_[i][0],a_[i][1]['s']+a_[i][1]['d'])<=(a_[i+1][0],a_[i+1][1]['s']) for i in(0,1)));en(100);ok('full energy puts it all back',[(k,b['s']) for n in('Alpha','Beta','Gamma') for k,b in dy(g,n)]==was)
    go(g);go(h);ok('links sync',dy(h,'Beta')[0][1]['after']==dy(h,'Alpha')[0][1]['id'])
    pl('Alpha').locator('.tick').click();ok('finishing unlocks the next','Beta unlocked' in g.inner_text('#toast') and 'wait' not in pl('Beta').get_attribute('class') and 'wait' in pl('Gamma').get_attribute('class'))
    for n in('Alpha','Beta','Gamma'):pl(n).locator('.what').click();g.click('[data-a=bdel]')
    g.click('[data-a=settings]');g.select_option('#g-clock','24');g.click('#dlg .go');g.click('[data-v=sky]');g.click('[data-a=tod]');g.click('.b:has-text("Module 7")');g.click('[data-a=bdel]')
    g.click('nav [data-v=home]');g.click('[data-a=settings]');g.uncheck('.cals input[value="team@group"]');g.click('#dlg .go');g.wait_for_timeout(1500);g.click('[data-a=next]');ok('unticking removes it','Team sync' not in ' '.join(txt()) and 'Shift' in ' '.join(txt()));go(g);go(h);go(g)
    DRIVE[0]=False;go(g);ok('drive off: calendar still works, says so',g.inner_text('#sync')=='Device sync failed, retry');DRIVE[0]=True;go(g);ok('recovers','Synced' in g.inner_text('#sync'))
    h.click('[data-a=settings]');h.screenshot(path=OUT+'/set.png');h.click('#dlg [data-a=close]')
    n5=len(S(h)['todos']);h.click('nav [data-v=todo]');h.fill('#f-todos','last second');h.click('#main form .go');h.click('#me');h.click('[data-a=out]');h.wait_for_timeout(2500);ok('sign out clears the device and shows sign-in',h.is_visible('#enter') and h.evaluate("Object.keys(localStorage).filter(k=>/v1|google|devices|who/.test(k)).length")==0)
    go(g);ok('last change was saved first',any(x['n']=='Last second' for x in S(g)['todos']) and len(S(g)['todos'])==n5+1)
    ME[0]='you';h.click('#enter');h.wait_for_timeout(2500);h.click('[data-t=skip]');h.wait_for_timeout(2500);y=h.evaluate("JSON.parse(localStorage['late-start-v1:u-you'])");ok('another account starts empty',y['todos']==[] and 'Other' in h.inner_text('#date') and all(not v for v in y['days'].values()));ok('accounts stored apart',len(FX)==1)
    h.click('#me');h.click('[data-a=erase]');h.click('#dlg .go');h.wait_for_timeout(2000);ok('delete removes that account only',len(FX)==0 and len(F)>0 and h.is_visible('#enter'));ME[0]='me';c3.close();log[:]=[x for x in log]
    n=len(auth);g.evaluate("sessionStorage.clear()");g.reload();g.wait_for_timeout(2000);ok('renews quietly on open',len(auth)==n+1 and auth[-1].get('prompt')=='none' and auth[-1].get('login_hint')=='me@example.com' and 'Synced' in g.inner_text('#sync'))
    g.goto(B+'#access_token=evil&expires_in=3600&state=zzz');g.reload();g.wait_for_timeout(500);ok('forged sign-in ignored','evil' not in (g.evaluate("sessionStorage.getItem('late-start-token')")or''))
    ok('service worker',g.evaluate("navigator.serviceWorker.ready.then(r=>!!r.active)"))
    c.unroute('**/config.js');c.set_offline(True);srv.terminate();srv.wait();g.reload();g.wait_for_timeout(500);ok('opens offline',g.locator('#hello').inner_text().split()[0].endswith('day'))
    ok('offline shows saved calendar','Shift' in (g.click('[data-a=next]') or ' '.join(txt())));s=c.new_cdp_session(g);print('install problems:',s.send('Page.getInstallabilityErrors'))
# sign-up list, in its own browser with the list switched on
srv=subprocess.Popen(['python3','-m','http.server','8123','-d',ROOT],stdout=-3,stderr=-3);time.sleep(1)
with sync_playwright() as p:
    b=p.chromium.launch();sent=[]
    def lst(r):
        j=json.loads(r.request.post_data);sent.append(j);r.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*'},content_type='application/json',body=json.dumps({'ok':True,'ask':j['id']=='idt-me',**({'sheet':'https://docs.google.com/spreadsheets/d/1'} if j['id']=='idt-me' else {})}))
    GH=[];NC=[]
    def gh(r):
        r.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*'},content_type='application/json',body=json.dumps(NC if '/comments' in r.request.url else GH))
    def visit(m):
        ME[0]=m;c=b.new_context(viewport={'width':1100,'height':900});c.route(re.compile('googleapis.com/calendar'),api);c.route(re.compile('googleapis.com/(upload/)?drive'),drive);c.route(re.compile('accounts.google.com'),login);c.route(re.compile('openidconnect'),info);c.route(re.compile('oauth2.googleapis.com/revoke'),lambda r:r.fulfill(status=200,body=''));c.route(re.compile('script.google.com'),lst);c.route(re.compile('api.github.com'),gh)
        c.route('**/config.js',lambda r:r.fulfill(content_type='text/javascript',body="window.GOOGLE_CLIENT_ID='x';window.SIGNUP_URL='https://script.google.com/macros/s/x/exec'"))
        g=c.new_page();g.goto(B);g.click('#enter');g.wait_for_timeout(4000)
        if g.locator('[data-t=skip]').count():g.click('[data-t=skip]')
        elif g.locator('#t-box').count():g.keyboard.press('Escape')
        g.wait_for_timeout(500);g.click('#me');return g
    g=visit('me');ok('sign-up sent, identity only',sent==[{'id':'idt-me'}]);ok('owner gets the list',g.get_attribute('#dlg a.btn','href')=='https://docs.google.com/spreadsheets/d/1')
    g.click('#dlg [data-a=close]');g.click('#tools [data-a=ask]');g.fill('#ask-t','Make it <pink>');g.click('[data-a=askchange]');g.wait_for_timeout(800);ok('allowed person asks Claude directly',sent[-1]=={'id':'idt-me','change':'Make it <pink>'} and 'Claude is building it' in g.inner_text('#toast') and not g.is_visible('#dlg'))
    k=len(auth);g.evaluate("(()=>{const t=JSON.parse(sessionStorage['late-start-token']);delete t.idt;sessionStorage['late-start-token']=JSON.stringify(t)})()");g.reload();g.wait_for_timeout(3000);ok('old sign-in renewed on open, once',len(auth)==k+1 and sent[-1]=={'id':'idt-me'})
    n=len(sent);g.evaluate("(()=>{const t=JSON.parse(sessionStorage['late-start-token']);delete t.idt;sessionStorage['late-start-token']=JSON.stringify(t)})()");g.click('#tools [data-a=ask]');g.fill('#ask-t','After renewing');g.click('[data-a=askchange]');g.wait_for_timeout(4000);ok('old sign-in renews, then sends once',[x for x in sent[n:] if 'change' in x]==[{'id':'idt-me','change':'After renewing'}] and 'Claude is building it' in g.inner_text('#toast'))
    now=lambda d=0:(datetime.datetime.now(datetime.timezone.utc)+datetime.timedelta(minutes=d)).strftime('%Y-%m-%dT%H:%M:%SZ');own={'login':'theggatonklenner'};bot={'login':'github-actions[bot]'}
    look=lambda:(g.evaluate('Asks.check()'),g.wait_for_timeout(900),g.click('nav [data-v=home]'));st=lambda:[a['st'] for a in g.evaluate("JSON.parse(localStorage['late-start-v1:u-me'])")['asks']]
    GH[:]=[{'number':7,'user':own,'body':'Make it <pink>','created_at':now(),'state':'open','comments':1},{'number':8,'user':own,'body':'After renewing','created_at':now(),'state':'open','comments':0},{'number':9,'user':{'login':'x'},'body':'Closes #8','pull_request':{'merged_at':now(-9)},'state':'closed'}]
    NC[:]=[{'user':bot,'body':'Claude use for this request'}];look();ok('both requests followed, strangers ignored',st()==['sent','sent'] and g.locator('.asked').count()==0)
    GH.append({'number':10,'user':bot,'body':'x Closes #7','pull_request':{'merged_at':None},'state':'open'});look();ok('waiting for approval',st()==['ready','sent'])
    GH[-1].update(state='closed',pull_request={'merged_at':now(-5)});NC[:]=[{'user':bot,'body':'Nothing was changed.\n\nIt already does <that>.\n\n- more'}];GH[1]['comments']=1;look();ok('told when live',st()==['live','none'] and 'Your change is live' in g.inner_text('#main') and 'It already does <that>.' in g.inner_text('#main') and 'Make it <pink>' in g.inner_text('#main'))
    g.locator('[data-a=askseen]').first.click();g.locator('[data-a=askseen]').first.click() if g.locator('.asked').count() else None;ok('notice goes away',g.locator('.asked').count()==0);g.click('#tools [data-a=ask]');ok('list shows status','Live' in g.inner_text('.reqs'));g.click('#dlg [data-a=close]')
    g=visit('other');ok('nobody else does',sent[-1]=={'id':'idt-other'} and g.locator('#dlg a.btn').count()==0 and 'never your plans' in g.inner_text('#dlg'));g.click('#dlg [data-a=close]');n=len(sent);g.click('#tools [data-a=ask]');g.fill('#ask-t','x');g.click('[data-a=askchange]');g.wait_for_timeout(500);ok('others still share it instead',not any('change' in x for x in sent[n:]));ok('permission looked up again',len(sent)==n+1)
srv.terminate()
print('FAILED' if bad else 'ALL PASS',log)
sys.exit(1 if bad else 0)
