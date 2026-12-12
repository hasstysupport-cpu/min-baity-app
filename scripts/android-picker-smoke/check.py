import hashlib
import json
import os
from pathlib import Path
import subprocess
from time import monotonic, sleep
from urllib.request import Request, urlopen
from urllib.error import URLError
import xml.etree.ElementTree as ET

out = Path(os.environ['PICKER_OUT'])
expected = {hashlib.sha256(p.read_bytes()).hexdigest() for p in Path(__file__).parent.joinpath('files').glob('*.jpg')}
app = 'qa.flash.pickerprobe'

def req(path, data=None, method=None):
    with urlopen(Request('http://127.0.0.1:4723' + path, data=None if data is None else json.dumps(data).encode(),
                         headers={'Content-Type':'application/json'}, method=method), timeout=90) as response:
        return json.load(response)['value']

def until(get, seconds=25):
    deadline = monotonic() + seconds
    while monotonic() < deadline:
        value = get()
        if value: return value
        sleep(1)
    raise RuntimeError('Expected visible picker state did not arrive')

for _ in range(30):
    try:
        if req('/status').get('ready'): break
    except URLError: sleep(1)
else: raise RuntimeError('Appium did not start')

sid = req('/session', {'capabilities':{'alwaysMatch':{
  'platformName':'Android','appium:automationName':'UiAutomator2','appium:deviceName':'Android Emulator',
  'appium:appPackage':app,'appium:appActivity':'.Probe','appium:noReset':True,
}}})['sessionId']

def call(path, data=None, method=None):
    return req(f'/session/{sid}'+path,data,method)

def screenshot(name):
    (out/f'{name}.png').write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p']))

def find(using, value):
    return call('/elements', {'using':using,'value':value})

def click(el):
    call('/element/'+el['element-6066-11e4-a52e-4f735466cecf']+'/click', {})

observed = set()
try:
    until(lambda: find('xpath', '//*[@text="MediaStore: 4 synthetic images published"]'))
    screenshot('gallery-published')
    for index in range(4):
        click(until(lambda:find('-android uiautomator','new UiSelector().text("CHOOSE SYNTHETIC IMAGE")') or find('-android uiautomator','new UiSelector().text("Choose synthetic image")'))[0])
        def tiles():
            source = call('/source')
            (out/f'picker-{index+1}.xml').write_text(source)
            # The system photo grid provides a thumbnail accessibility label.
            # Use only the four distinct on-device image nodes, not coordinates.
            matches = find('xpath', '//*[contains(@resource-id,"icon_thumbnail") or contains(@resource-id,"image_thumbnail")]')
            if len(matches) == 4: return matches
            matches = find('xpath', '//*[@clickable="true" and (contains(@content-desc,"Photo taken") or contains(@content-desc,"Image taken"))]')
            if len(matches) == 4: return matches
            matches = find('xpath', '//*[contains(@resource-id,":id/picker_tab_recyclerview") or contains(@resource-id,":id/recycler_view")]//*[@clickable="true" and descendant::*[@class="android.widget.ImageView"]]')
            return matches if len(matches) == 4 else None
        visible = until(tiles, seconds=40)
        screenshot(f'picker-{index+1}')
        click(visible[index])
        def selection():
            source = call('/source')
            for node in ET.fromstring(source).iter():
                text = node.attrib.get('text','')
                if text.startswith('Selected JPEG SHA256: '): return text.rsplit(' ',1)[-1]
        actual = until(selection)
        if actual not in expected or actual in observed:
            raise RuntimeError('The selected bytes were not a new synthetic fixture JPEG')
        observed.add(actual)
        screenshot(f'selected-{index+1}')
    assert observed == expected
    (out/'RESULT.txt').write_text('PASS: Four distinct synthetic JPEGs selected by Android UI element; all byte hashes matched. No Flash APK or backend used.\n')
except Exception as error:
    screenshot('failure')
    (out/'RESULT.txt').write_text(f'FAIL: {error}\n')
    raise
finally:
    call('',method='DELETE')
