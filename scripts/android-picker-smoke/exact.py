"""One exact-APK onboarding attempt; all identities and document bytes are synthetic."""
import json
import os
from pathlib import Path
import secrets
import subprocess
from time import monotonic, sleep
from urllib.request import Request, urlopen
from urllib.error import URLError
import xml.etree.ElementTree as ET

out = Path(os.environ['PICKER_OUT'])
app = 'app.minbaity.demo'
steps = []

def record(step):
    steps.append(step)
    (out/'RESULT.txt').write_text('\n'.join(steps)+'\n')

def req(path, data=None, method=None):
    r = Request('http://127.0.0.1:4723'+path, data=None if data is None else json.dumps(data).encode(),
                headers={'Content-Type':'application/json'}, method=method)
    try:
        with urlopen(r, timeout=70) as response: return json.load(response)['value']
    except URLError as e:
        raise RuntimeError(f'Appium request failed ({getattr(e, "code", "connection")})') from None

def until(get, failure, seconds=30):
    deadline=monotonic()+seconds
    while monotonic()<deadline:
        found=get()
        if found: return found
        sleep(1)
    raise RuntimeError(failure)

def ready():
    try: return req('/status').get('ready')
    except RuntimeError: return False

until(ready,'Appium did not become ready')
sid=req('/session',{'capabilities':{'alwaysMatch':{'platformName':'Android','appium:automationName':'UiAutomator2',
    'appium:deviceName':'Android Emulator','appium:appPackage':app,'appium:appActivity':'.MainActivity','appium:noReset':True}}})['sessionId']

def call(path,data=None,method=None): return req(f'/session/{sid}'+path,data,method)
def find(using,value): return call('/elements',{'using':using,'value':value})
def xpath(query): return find('xpath',query)
def el_id(el): return el['element-6066-11e4-a52e-4f735466cecf']
def click(el): call('/element/'+el_id(el)+'/click',{})
def screenshot(name): (out/f'{name}.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))
def xstr(text): return json.dumps(text,ensure_ascii=False)
def text(label, like=False):
    x=xstr(label)
    return xpath(f'//*[contains(@text,{x}) or contains(@content-desc,{x})]') if like else xpath(f'//*[@text={x} or @content-desc={x}]')

def clickable(label): return xpath(f'//*[@clickable="true" and (@text={xstr(label)} or @content-desc={xstr(label)} or descendant::*[@text={xstr(label)}])]')
def tap_text(label): click(until(lambda:clickable(label) or text(label), 'Button not found: '+label)[-1])

def scroll(query, label):
    matches=xpath(query)
    if matches: return matches[0]
    selector='new UiScrollable(new UiSelector().scrollable(true)).setMaxSearchSwipes(6).scrollIntoView(new UiSelector().textContains('+xstr(label)+'))'
    found=find('-android uiautomator',selector)
    matches=xpath(query)
    if matches: return matches[0]
    if found: return found[0]
    raise RuntimeError('Element not found on scroll: '+label)

def field(hint,value):
    query='//*[@class="android.widget.EditText" and (contains(@text,'+xstr(hint)+') or contains(@hint,'+xstr(hint)+'))]'
    el=scroll(query,hint)
    call('/element/'+el_id(el)+'/value',{'text':value,'value':list(value)})
    if call('/appium/device/is_keyboard_shown'):
        call('/appium/device/hide_keyboard',{})

def picker_tiles():
    matches=xpath('//*[contains(@resource-id,"icon_thumbnail") or contains(@resource-id,"image_thumbnail")]')
    if len(matches)==4: return matches
    matches=xpath('//*[@clickable="true" and (contains(@content-desc,"Photo taken") or contains(@content-desc,"Image taken"))]')
    if len(matches)==4: return matches
    matches=xpath('//*[contains(@resource-id,":id/picker_tab_recyclerview") or contains(@resource-id,":id/recycler_view")]//*[@clickable="true" and descendant::*[@class="android.widget.ImageView"]]')
    return matches if len(matches)==4 else None

def row(kind,label):
    x=xstr(label)
    return f'//*[@clickable="true" and (contains(@resource-id,"pick-{kind}") or starts-with(@content-desc,{x}))]'

try:
    until(lambda:text('أوافق وأكمل') or text('دخول'),'Consent or login not visible')
    if text('أوافق وأكمل'): tap_text('أوافق وأكمل')
    tap_text('استلم مشاوير')
    tap_text('معندكش حساب؟ سجّل')
    until(lambda:text('حساب سواق جديد'),'Fresh driver signup did not open')
    password=secrets.token_hex(20)
    for hint,value in [('اسمك زي ما تحب','QA Flash Synthetic Review 987'),('01xxxxxxxxx','01000000987'),('6 حروف على الأقل',password),('اكتبه تاني',password)]:
        field(hint,value)
    tap_text('سجّل')
    until(lambda:text('الاسم زي البطاقة'),'Application form did not open')
    screenshot('01-application')
    record('Fresh synthetic signup reached the application form.')
    for index,(kind,label) in enumerate([('id_card','بطاقتك'),('selfie','صورة سيلفي'),('vehicle','صورة التوك توك'),('papers','أوراق العربية')]):
        query=row(kind,label)
        click(scroll(query,label))
        sleep(1)
        for permission in ['Allow all photos','Allow','السماح']:
            if clickable(permission): tap_text(permission); break
        tiles=until(picker_tiles,'Four system-picker elements not visible: '+kind)
        screenshot(f'02-picker-{kind}')
        click(tiles[index])
        until(lambda:xpath(query+'[contains(@content-desc,"اترفعت") or descendant::*[contains(@text,"اترفعت")]]'),'Attachment not shown: '+kind)
        screenshot(f'03-attached-{kind}')
        record('Local attachment visible: '+kind)
    terms='أوافق على شروط'
    click(scroll('//*[@clickable="true" and (contains(@resource-id,"accept-terms") or contains(@content-desc,"أوافق على شروط"))]',terms))
    # Reopen the top of the form with UiScrollable, not an edge swipe.
    find('-android uiautomator','new UiScrollable(new UiSelector().scrollable(true)).scrollToBeginning(6)')
    field('مثال: ٣٢٤٥ ر','3245')
    field('١٤ رقم زي البطاقة','00000000000000')
    submit=scroll('//*[@clickable="true" and (contains(@resource-id,"submit-driver") or @content-desc="ابعت الطلب" or descendant::*[@text="ابعت الطلب"])]','ابعت الطلب')
    screenshot('04-before-submit')
    record('Pre-submit checkpoint: four synthetic attachments selected; no submit yet.')
    click(submit)
    record('Submit tapped once. Waiting for the pending screen.')
    until(lambda:text('طلبك تحت المراجعة'),'APK did not reach pending after submit',70)
    screenshot('05-pending')
    record('PASS: the exact APK showed the pending-review state after the four-document application.')
except Exception as error:
    # Do not export any in-progress auth field or app page before reaching application.
    if steps: screenshot('failure')
    record('FAIL: '+str(error))
    raise
finally:
    call('',method='DELETE')
