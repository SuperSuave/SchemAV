import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDeviceTemplateFromSpecText,
  normalizeDraftTemplate,
  parseDraftTemplateJson,
  summarizePortDraft,
} from './deviceTemplateDraft';

test('normalizeDraftTemplate expands port counts, normalizes enums, and builds a valid template', () => {
  const template = normalizeDraftTemplate(
    {
      manufacturer: '  AVCorp ',
      model: 'DSP-X',
      productName: 'DSP-X Audio Processor',
      category: 'Audio DSP',
      rackUnits: 2,
      powerConsumptionWatts: 45.4,
      poeBudgetWatts: 0,
      notes: '8x8 DSP',
      ports: [
        { name: 'HDMI IN', direction: 'input', signalCategory: 'Video', connectorType: 'HDMI', count: 3 },
        { name: 'HDMI OUT', direction: 'output', signalCategory: 'video', connectorType: 'HDMI', count: 2 },
        { name: 'Dante', direction: 'bidirectional', signalCategory: 'Dante', connectorType: 'RJ45', count: 2 },
        { name: 'Mic', direction: 'input', signalCategory: 'microphone', connectorType: 'XLR' },
        { name: 'Bogus', direction: 'sideways', signalCategory: 'video', connectorType: 'HDMI' },
      ],
    },
    { id: 'custom-spec-test', sourceNote: 'Drafted from spec' }
  );
  assert.equal(template.id, 'custom-spec-test');
  assert.equal(template.manufacturer, 'AVCorp');
  assert.equal(template.model, 'DSP-X');
  assert.equal(template.category, 'dsp');
  assert.equal(template.rackUnits, 2);
  assert.equal(template.powerConsumptionWatts, 45);
  assert.equal(template.poeBudgetWatts, 0);
  assert.equal(template.inputs.length, 4);
  assert.deepEqual(
    template.inputs.map((p) => p.name),
    ['HDMI IN 1', 'HDMI IN 2', 'HDMI IN 3', 'Mic']
  );
  assert.equal(template.outputs.length, 4);
  assert.equal(template.outputs[0].connectorType, 'HDMI');
  assert.equal(template.outputs[2].connectorType, 'RJ45');
  assert.equal(template.outputs[2].signalCategory, 'dante');
  assert.equal(template.outputs[2].direction, 'bidirectional');
  assert.equal(template.inputs[3].signalCategory, 'audio-mic');
  assert.match(template.notes || '', /8x8 DSP/);
  assert.match(template.notes || '', /Drafted from spec/);
  assert.ok(template.height >= 110);
  assert.equal(summarizePortDraft(template), '4 inputs · 4 outputs');
});

test('normalizeDraftTemplate supplies category defaults when no ports are found', () => {
  const amp = normalizeDraftTemplate({ manufacturer: 'AVCo', model: 'AMP-200', category: 'amplifier' });
  assert.equal(amp.inputs.length, 2);
  assert.equal(amp.outputs.length, 2);
  assert.equal(amp.outputs[0].connectorType, 'Speakon');
  assert.equal(amp.outputs[0].signalCategory, 'audio-speaker');

  const unknown = normalizeDraftTemplate({});
  assert.equal(unknown.manufacturer, 'Unknown');
  assert.equal(unknown.model, 'Draft Device');
  assert.equal(unknown.category, 'control');
  assert.ok(unknown.inputs.length + unknown.outputs.length > 0);
  assert.ok(unknown.id.startsWith('custom-spec-'));
});

test('extractDeviceTemplateFromSpecText drafts category, rack units, model, and ports', () => {
  const text = [
    'Extron DTP2 T 201',
    'Product Name: DTP2 T 201 HDMI Transmitter',
    'Model: DTP2 T 201',
    'The DTP2 T 201 is an HDBaseT transmitter with 2 HDMI inputs and 1 HDBaseT output.',
    'Power consumption: 18 W',
    'Rack mount: 1U, half rack width',
    'USB-C configuration port',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://example.com/dtp2',
    id: 'custom-spec-heuristic',
  });
  assert.equal(template.manufacturer, 'Extron');
  assert.match(template.model, /DTP2|HDMI Transmitter/i);
  assert.equal(template.category, 'video-switch');
  assert.equal(template.rackUnits, 1);
  assert.equal(template.powerConsumptionWatts, 18);
  assert.ok(template.inputs.length >= 1);
  assert.ok(template.outputs.length >= 1);
  assert.ok(template.inputs.some((p) => p.connectorType === 'HDMI'));
  assert.ok(template.outputs.some((p) => p.connectorType === 'HDBaseT' || p.connectorType === 'HDMI'));
  assert.match(template.notes || '', /example\.com/);
});

test('extractDeviceTemplateFromSpecText detects amplifiers, speakers, and default ports', () => {
  const ampText = `AVCo Power Amplifier
Model: AMP-4-600
4-channel power amplifier, 600 W per channel.
2 Euroblock inputs, 4 Speakon outputs.
Power consumption: 1200 W
2U rack height`;
  const amp = extractDeviceTemplateFromSpecText(ampText, { fileName: 'amp-spec.txt' });
  assert.equal(amp.manufacturer, 'AVCo');
  assert.equal(amp.category, 'amplifier');
  assert.equal(amp.rackUnits, 2);
  assert.equal(amp.amplifierChannelWatts, 600);
  assert.equal(amp.powerConsumptionWatts, 1200);
  assert.ok(amp.inputs.some((p) => p.connectorType === 'Euroblock'));
  assert.ok(amp.outputs.some((p) => p.connectorType === 'Speakon'));
  assert.ok(amp.outputs.some((p) => p.signalCategory === 'audio-speaker'));

  const unknownBrand = extractDeviceTemplateFromSpecText('AVCorp DSP-X Audio Processor\n4 HDMI inputs, 2 HDMI outputs');
  assert.equal(unknownBrand.manufacturer, 'AVCorp');
  assert.equal(unknownBrand.category, 'dsp');

  const singleLine = extractDeviceTemplateFromSpecText(
    'ClearSound CS-AMP 4 Power Amplifier. Model: CS-AMP 4. 4-channel amplifier, 600 W per channel. 2 Euroblock inputs, 4 Speakon outputs. 2U rack height.'
  );
  assert.equal(singleLine.manufacturer, 'ClearSound');
  assert.equal(singleLine.model, 'CS-AMP 4');
  assert.equal(singleLine.category, 'amplifier');
  assert.equal(singleLine.rackUnits, 2);
  assert.equal(singleLine.inputs.length, 2);
  assert.equal(singleLine.outputs.length, 4);

  const processor = extractDeviceTemplateFromSpecText(
    'AVCorp DSP-X Audio Processor\nModel: DSP-X\n1U rack processor with 8 mic/line inputs, 8 outputs, Dante, and 2 HDMI inputs. Power consumption: 45 W.'
  );
  assert.equal(processor.category, 'dsp');
  assert.equal(processor.rackUnits, 1);
  assert.equal(processor.inputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'audio-mic').length, 8);
  assert.ok(processor.inputs.some((p) => p.connectorType === 'HDMI'));
  assert.equal(processor.outputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'audio-line').length, 8);

  const textWithoutPorts = 'Shure MX418 Gooseneck Microphone, cardioid condenser mic for podium use.';
  const mic = extractDeviceTemplateFromSpecText(textWithoutPorts);
  assert.equal(mic.category, 'audio-source');
  assert.ok(mic.outputs.length > 0);
});

test('extractDeviceTemplateFromSpecText drafts PDU power and control facts without media ports', () => {
  const text = [
    'Legrand AV | Select Series PDU with RackLink™, 9 Outlet 20A',
    'Brand: Middle Atlantic',
    'Model: RLNK-920R',
    'Category: Power',
    'Monitor and manage all your Select Series PDUs from a network of digital signage displays.',
    'Industry-leading network security and support of IT protocols for demanding end users SSH',
    'HTTPS',
    '20 Amps',
    '9 Outlets',
    'After easy set-up, you get individual IP outlet control for 4 outlets.',
    'Connect to the Legrand AV Unified Cloud Platform. RackLink-enabled PDUs support remote monitoring.',
    'Accessories: DisplayPort cables and HDMI adapters are sold separately.',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.legrandav.com/products/power/intelligent_power/select_pdu_with_racklink/RLNK-920R',
  });
  assert.equal(template.manufacturer, 'Middle Atlantic');
  assert.equal(template.model, 'RLNK-920R');
  assert.equal(template.category, 'power');
  assert.equal(template.inputs.length, 2);
  assert.ok(template.inputs.some((p) => p.name === 'AC IN' && p.connectorType === 'IEC-AC' && p.signalCategory === 'power'));
  assert.ok(template.inputs.some((p) => p.name === 'Network' && p.connectorType === 'RJ45' && p.signalCategory === 'network'));
  assert.equal(template.outputs.length, 9);
  assert.ok(template.outputs.every((p) => p.connectorType === 'IEC-AC' && p.signalCategory === 'power'));
  assert.ok(![...template.inputs, ...template.outputs].some((p) => /HDMI|DisplayPort/i.test(p.connectorType)));
  assert.match(template.notes || '', /Local rule-based spec draft/);
  assert.match(template.notes || '', /20 A rating/);
  assert.match(template.notes || '', /9 outlets/);
  assert.match(template.notes || '', /4 individually controllable/);
  assert.match(template.notes || '', /RLNK-920R/);
});

test('extractDeviceTemplateFromSpecText lets an explicit Category line override weak keyword matches', () => {
  const template = extractDeviceTemplateFromSpecText(
    'AVCo DisplayWall Controller\nBrand: AVCo\nModel: PDU-8\nCategory: Power\n8 outlets, 15 A, network monitoring port.'
  );
  assert.equal(template.category, 'power');
  assert.equal(template.outputs.length, 8);
  assert.ok(template.inputs.some((p) => p.connectorType === 'RJ45'));
});

test('normalizeDraftTemplate resolves compound category names without generic switch or power mistakes', () => {
  const cases: [string, string][] = [
    ['Network Switch', 'network'],
    ['Ethernet Switch', 'network'],
    ['AV over IP Switch', 'network'],
    ['Power Switch', 'power'],
    ['Power Amplifier', 'amplifier'],
    ['Power Distribution', 'power'],
    ['Audio DSP', 'dsp'],
    ['Video Switcher', 'video-switch'],
    ['PTZ Camera', 'video-source'],
  ];
  for (const [category, expected] of cases) {
    assert.equal(normalizeDraftTemplate({ category }).category, expected, category);
  }
});

test('extractDeviceTemplateFromSpecText detects PDU facts without an explicit category line', () => {
  const noCategory = extractDeviceTemplateFromSpecText(
    'Select Series PDUs with RackLink. 20 Amps. 9 Outlets. Individual IP outlet control for 4 outlets. SSH and HTTPS.'
  );
  assert.equal(noCategory.category, 'power');
  assert.ok(noCategory.inputs.some((p) => p.name === 'Network' && p.connectorType === 'RJ45'));
  assert.equal(noCategory.outputs.length, 9);
  assert.match(noCategory.notes || '', /20 A rating/);

  const urlOnly = extractDeviceTemplateFromSpecText(
    'PDU-8\nBrand: AVCo\nModel: PDU-8\n8 outlets, 15 A. Manual: https://example.com/spec'
  );
  assert.equal(urlOnly.category, 'power');
  assert.equal(urlOnly.inputs.length, 1);
  assert.ok(!urlOnly.inputs.some((p) => p.connectorType === 'RJ45'));
  assert.equal(urlOnly.outputs.length, 8);

  const hardwired = extractDeviceTemplateFromSpecText(
    'PDU-8\nBrand: AVCo\nModel: PDU-8\nHardwired 8 outlets, 15 A.'
  );
  assert.equal(hardwired.inputs[0].name, 'AC Feed');
});

test('extractDeviceTemplateFromSpecText keeps generic counts out of video switcher ports', () => {
  const video = extractDeviceTemplateFromSpecText(
    'AVCo 4K Video Switcher\nModel: VS-4K\n4K video switcher with audio de-embedding. 4 inputs and 2 outputs. 4 HDMI inputs and 2 HDMI outputs.'
  );
  assert.equal(video.category, 'video-switch');
  const allPorts = [...video.inputs, ...video.outputs];
  assert.ok(allPorts.length > 0 && allPorts.some((p) => p.connectorType === 'HDMI'));
  assert.ok(!allPorts.some((p) => p.connectorType === 'Euroblock'));
});

test('extractDeviceTemplateFromSpecText drafts a Dante ceiling microphone with separate network and mic-link RJ45 ports', () => {
  const text = [
    'Legrand AV | Vaddio EasyIP-CeilingMIC-D EasyIP CeilingMIC D Microphone',
    'Brand: Vaddio',
    'Model: EasyIP-CeilingMIC-D',
    'Category: Audio',
    'EasyIP CeilingMIC D overhead microphones with Dante networked audio deliver professional audio quality for superior conferencing experiences.',
    'Key Features:',
    'Dante networked audio signal for easy system routing',
    'Built-in digital signal processor (DSP)',
    'With full 360-degree pickup coverage, one EasyIP CeilingMIC D provides excellent coverage for an average size meeting room table. Ensure clear coverage of all meeting participants in larger spaces with multiple ceiling microphones - the number of microphones is only limited by the availability of network switch ports.',
    'The DSP in the interface box receives its AEC reference from the far end and applies it to individual mic elements.',
    'With its plug-and-play design, installation is as simple as connecting a Cat-5e cable between the network switch PoE port and the EasyIP CeilingMIC D microphone receiver. Power, control and audio are all incorporated into the single cable.',
    'The CeilingMIC pendant includes a 3 ft. (0.9 meters) adjustable drop cable and with a standard RJ45 jack connection, the pendant can be extended to a total length of 15 ft. (4.6 meters) from the interface box.',
    "Configure and fine-tune the DSP easily with Vaddio's desktop configuration tool.",
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.legrandav.com/products/audio/microphones/easyip-ceilingmic-d',
  });
  assert.equal(template.manufacturer, 'Vaddio');
  assert.equal(template.model, 'EasyIP-CeilingMIC-D');
  assert.equal(template.category, 'audio-source');
  assert.equal(template.rackUnits, undefined);
  assert.equal(template.inputs.length, 1);
  assert.equal(template.inputs[0].name, 'Mic Link');
  assert.equal(template.inputs[0].connectorType, 'RJ45');
  assert.equal(template.inputs[0].signalCategory, 'audio-mic');
  assert.equal(template.outputs.length, 1);
  assert.equal(template.outputs[0].name, 'Dante / PoE');
  assert.equal(template.outputs[0].connectorType, 'RJ45');
  assert.equal(template.outputs[0].signalCategory, 'dante');
  assert.match(template.notes || '', /Dante audio, PoE power, and control share one RJ45 port/);
  assert.match(template.notes || '', /separate RJ45 cable/);
});

test('extractDeviceTemplateFromSpecText handles simpler Dante mics and broad Audio category labels', () => {
  const singlePort = extractDeviceTemplateFromSpecText(
    'AVCo Dante Ceiling Microphone\nModel: DM-1\nDante networked audio microphone with a single RJ45 PoE connection to the network switch.'
  );
  assert.equal(singlePort.category, 'audio-source');
  assert.equal(singlePort.inputs.length, 0);
  assert.equal(singlePort.outputs.length, 1);
  assert.equal(singlePort.outputs[0].connectorType, 'RJ45');
  assert.equal(singlePort.outputs[0].signalCategory, 'dante');

  const titleDsp = extractDeviceTemplateFromSpecText(
    'Shure MXA920 Ceiling Array Microphone\nBrand: Shure\nModel: MXA920\nCategory: Audio\nCeiling array microphone with built-in DSP and Dante output.'
  );
  assert.equal(titleDsp.category, 'audio-source');
  assert.equal(titleDsp.outputs.length, 1);
  assert.equal(titleDsp.outputs[0].connectorType, 'RJ45');

  const processor = extractDeviceTemplateFromSpecText(
    'AVCo Audio Processor\nModel: DSP-8\nCategory: Audio\n8x8 audio DSP with 4 Euroblock inputs and 4 Euroblock outputs.'
  );
  assert.equal(processor.category, 'dsp');
});

test('extractDeviceTemplateFromSpecText avoids fake RJ45 ports from software mentions and XLR links', () => {
  const wireless = extractDeviceTemplateFromSpecText(
    'AVCo Wireless Receiver\nModel: RX-2\nDante audio over RJ45 network ports. Each transmitter connects to the microphone with an XLR cable. 2 XLR outputs.'
  );
  assert.equal(wireless.category, 'audio-source');
  const wirelessPorts = [...wireless.inputs, ...wireless.outputs];
  assert.ok(!wirelessPorts.some((p) => p.name === 'Mic Link'));
  assert.ok(!wirelessPorts.some((p) => p.connectorType === 'RJ45' && p.signalCategory === 'audio-mic'));
  assert.ok(wirelessPorts.some((p) => p.connectorType === 'XLR' && p.signalCategory === 'audio-line'));

  const analog = extractDeviceTemplateFromSpecText(
    'AVCo Analog Gooseneck Microphone\nModel: GM-1\nXLR output. Compatible with Dante Controller software. Includes a 10 ft cable to the transmitter.'
  );
  const analogPorts = [...analog.inputs, ...analog.outputs];
  assert.ok(!analogPorts.some((p) => p.connectorType === 'RJ45'));
  assert.ok(analogPorts.some((p) => p.connectorType === 'XLR'));

  const networkCableOnly = extractDeviceTemplateFromSpecText(
    'AVCo Ceiling Microphone\nModel: CM-3\nDante microphone. Connect the network switch PoE port to the microphone with a Cat-5e cable.'
  );
  assert.equal(networkCableOnly.inputs.length, 0);
  assert.equal(networkCableOnly.outputs.length, 1);
  assert.equal(networkCableOnly.outputs[0].connectorType, 'RJ45');
});

test('extractDeviceTemplateFromSpecText infers broad Video labels, ignores desktop control software, and handles Dante receivers', () => {
  const projector = extractDeviceTemplateFromSpecText(
    'AVCo Projector\nModel: PJ-1\nCategory: Video\n4K laser projector with HDMI input.'
  );
  assert.equal(projector.category, 'display');
  assert.ok(projector.inputs.some((p) => p.connectorType === 'HDMI'));

  const ceiling = extractDeviceTemplateFromSpecText(
    'AVCo Ceiling Microphone\nModel: CM-2\nCategory: Audio\nDante microphone with RJ45 output. Configure it with desktop control software.'
  );
  assert.equal(ceiling.category, 'audio-source');
  assert.equal(ceiling.rackUnits, undefined);

  const receiver = extractDeviceTemplateFromSpecText(
    'AVCo Dante Receiver\nModel: DR-1\nDante audio receiver with primary and secondary RJ45 ports and 2 XLR outputs.'
  );
  assert.equal(receiver.category, 'audio-source');
  assert.equal(receiver.inputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'dante').length, 2);
  assert.equal(receiver.outputs.filter((p) => p.connectorType === 'XLR').length, 2);

  const redundantMic = extractDeviceTemplateFromSpecText(
    'AVCo Dante Ceiling Microphone\nModel: DM-9\nDante microphone with redundant primary and secondary RJ45 ports and PoE.'
  );
  assert.equal(redundantMic.outputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'dante').length, 2);
});

test('parseDraftTemplateJson handles raw JSON and fenced JSON, and rejects invalid output', () => {
  const raw = JSON.stringify({
    manufacturer: 'AVCorp',
    model: 'SW-24',
    category: 'network',
    rackUnits: 1,
    poeBudgetWatts: 370,
    ports: [{ name: 'RJ45', direction: 'output', signalCategory: 'network', connectorType: 'RJ45', count: 24 }],
  });
  const parsed = parseDraftTemplateJson(raw, { id: 'custom-spec-ai', sourceNote: 'Drafted from spec sheet' });
  assert.equal(parsed.id, 'custom-spec-ai');
  assert.equal(parsed.category, 'network');
  assert.equal(parsed.outputs.length, 24);
  assert.equal(parsed.poeBudgetWatts, 370);

  const fenced = '```json\n' + raw + '\n```';
  assert.equal(parseDraftTemplateJson(fenced).outputs.length, 24);

  const surrounded = `Here is the draft:\n${raw}\nDone.`;
  assert.equal(parseDraftTemplateJson(surrounded).model, 'SW-24');

  assert.throws(() => parseDraftTemplateJson('not json at all'), /valid JSON/i);
  assert.throws(() => parseDraftTemplateJson('[1,2,3]'), /valid JSON/i);
  assert.throws(() => parseDraftTemplateJson('[]'), /valid JSON/i);
});

test('extractDeviceTemplateFromSpecText drafts Q-SYS NV-32-H as a video switcher from real spec rows', () => {
  const text = [
    'NV-32-H (Core Capable)',
    'Q-SYS NV-32-H network video endpoint and HDMI switcher with HDMI switching for networked AV.',
    'Audio I/O',
    'HDMI inputs | 8-channel PCM audio, Q-SYS routable',
    'HDMI outputs | 8-channel PCM audio, Q-SYS routable',
    'Analog input | 3.5 mm unbalanced stereo mic/line input',
    'Analog output | 3.5 mm unbalanced stereo line output',
    'Video I/O',
    'HDMI 2.0 inputs | 3x HDMI capable of receiving source input video formats up to 4K60 4:4:4',
    'HDMI 2.0 outputs | 2x HDMI capable of scaling and outputting video formats up to 4K60 4:4:4',
    'Scaler | Each HDMI output features a robust 4K60 4:4:4 scaler',
    'Connectors',
    'RS-232 | Three-pin Euroblock terminal connector for Q-SYS control of third-party devices',
    'GPIO | Euroblock terminal connector for Q-SYS control of third-party devices',
    'LAN A | Gigabit LAN connection for interfacing with Q-LAN. PoE 802.3bt Type 4 for power.',
    'LAN B | Redundant connection for audio & control traffic (Core Mode only)',
    'Audio input | Signal to Noise: 90 dBFS',
    'Audio output | Signal to Noise: 90 dBFS',
    'Power',
    'Power over Ethernet specification/wattage | Conforms to IEEE 802.3bt Type 4',
    'Physical power supply info | 48 V DC Nominal, 1.5 A on 2-pin Euro connector',
    'Aux power supply accessory | 90 W PoE injector (POE-90W-PSU) sold separately',
    'Mounting options | Rack-mountable, 1RU half-rack width',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.qsys.com/products/q-sys/video/nv-series/nv-32-h-core-capable',
  });
  assert.equal(template.manufacturer, 'Q-SYS');
  assert.equal(template.model, 'NV-32-H');
  assert.equal(template.category, 'video-switch');
  assert.equal(template.rackUnits, 1);
  assert.equal(template.powerConsumptionWatts, undefined);
  assert.equal(template.poeBudgetWatts, undefined);
  assert.equal(template.inputs.length, 8);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI' && p.direction === 'input').length, 3);
  assert.equal(template.inputs.filter((p) => p.connectorType === '3.5mm').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RS-232' && p.signalCategory === 'control').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'control').length, 1);
  assert.deepEqual(
    template.inputs.filter((p) => p.connectorType === 'RJ45').map((p) => p.name),
    ['LAN A', 'LAN B']
  );
  assert.equal(template.outputs.length, 3);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDMI').length, 2);
  assert.equal(template.outputs.filter((p) => p.connectorType === '3.5mm').length, 1);
  assert.ok(!template.outputs.some((p) => p.connectorType === 'RJ45'));
});

test('extractDeviceTemplateFromSpecText drafts Q-SYS Core 110f analog I/O and ignores resource and v1 feature text', () => {
  const text = [
    'Core 110f',
    'The Q-SYS Core 110f v2 processor is a network audio DSP with 24 channels of analog I/O, including 8 configurable Flex channels.',
    'A/V-to-USB Application Guide - Introduction',
    'MD-110 Installation Guide',
    'Technical Note - USB',
    'Feature Changes: Core 110f will no longer feature 16 x 16 GPIO. 2x USB Type A ports have been replaced.',
    'Software-based Dante is now supported on the Q-SYS Core 110f.',
    'Model Core 110f',
    'Input Frequency Response',
    'Input THD+N @ 1KHz',
    '@ +21 dBu Sensistivity & +21 dBu input | < 0.1%',
    'Input Impedance (balanced) | 5K Ohms Nominal',
    'Overall Dimensions/Weight | Device Height: 44 mm (1.75 in)',
    'USB B',
    'Bit Depth | 16-bit',
    'Number of Channels | up to 16 × 16',
    'Power Consumption | 60 watts, typical. 120 watts max',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.qsys.com/products-solutions/q-sys/processing/core-110f',
  });
  assert.equal(template.manufacturer, 'Q-SYS');
  assert.equal(template.model, 'Core 110f');
  assert.equal(template.category, 'dsp');
  assert.equal(template.inputs.filter((p) => p.connectorType === 'Euroblock').length, 8);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'USB-B').length, 1);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'Euroblock').length, 8);
  assert.ok(![...template.inputs, ...template.outputs].some((p) => p.connectorType === 'RJ45' || p.connectorType === 'USB-A'));
  assert.match(template.notes || '', /24 channels of analog I\/O \(8 inputs, 8 outputs; 8 Flex channels configurable as input or output\)/);
});

test('extractDeviceTemplateFromSpecText reads QSC K10.2 connector rows and ignores Revit accessory model names', () => {
  const text = [
    'QSC K10.2 | K.2 Series | Powered | Loudspeakers',
    'Revit Model - Yoke Mount',
    'The K10.2 is a 2-way active loudspeaker with a 10-inch woofer.',
    'Specifications',
    'Model | K10.2',
    'Configuration | Multi-purpose, 2-way active loudspeaker',
    'Controls | Power',
    '3 × Level',
    'Indicators | Monochrome LCD Display 45 mm × 25.4 mm (1.75-inch x 1-inch)',
    '3 × Input Signal LED',
    'Connectors | 2 × locking XLR/F ¼-inch combo (Mic/Line Input and Hi-Z/Line Input',
    '1 × 3.5 mm TRS (Stereo Input)',
    '2 × XLR/M (Loop-thru Output)',
    '1 × XLR/M (Mix Output)',
    '1 × locking IEC power connector',
    'AC Power Input | Universal power supply 100 – 240 VAC, 50 – 60 Hz',
    'AC Power Consumption 1/8th Power 2 | 100 VAC, 2.1 A / 120 VAC, 1.9 A / 240 VAC, 1.1 A',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.qsc.com/solutions-products/loudspeakers/portable/powered/portable-pa/k2-series/k102',
  });
  assert.equal(template.manufacturer, 'QSC');
  assert.equal(template.model, 'K10.2');
  assert.equal(template.category, 'speaker');
  assert.equal(template.rackUnits, undefined);
  assert.equal(template.inputs.length, 3);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'XLR' && p.direction === 'input').length, 2);
  assert.equal(template.inputs.filter((p) => p.connectorType === '3.5mm').length, 1);
  assert.equal(template.outputs.length, 3);
  assert.ok(template.outputs.every((p) => p.connectorType === 'XLR' && p.direction === 'output'));
});

test('extractDeviceTemplateFromSpecText handles Shure AD4Q related products and four-channel XLR outputs', () => {
  const text = [
    'AD4Q - Four-Channel Digital Wireless Receiver - Shure USA',
    'Brand: Shure',
    'Model: AD4Q-DC=-A',
    'Category: Audio',
    'Four-Channel Digital Wireless Receiver',
    'Switchable XLR and AES3 outputs',
    'Configurable Ethernet switch for redundant Dante or AES67 digital output',
    'Related Products',
    'Wall-Mounted Wideband Antenna',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.shure.com/en-US/products/wireless-systems/axient_digital/ad4q',
  });
  assert.equal(template.manufacturer, 'Shure');
  assert.equal(template.model, 'AD4Q');
  assert.equal(template.category, 'audio-source');
  assert.equal(template.rackUnits, undefined);
  assert.equal(template.inputs.length, 0);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'XLR').length, 4);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'dante').length, 2);
  assert.match(template.notes || '', /Dante audio uses two redundant RJ45 ports/);
});

test('extractDeviceTemplateFromSpecText keeps HDMI input and output counts separate', () => {
  const fourTwo = extractDeviceTemplateFromSpecText(
    'AVCo Video Processor\nModel: VP-4\n4 HDMI inputs and 2 HDMI outputs.'
  );
  assert.equal(fourTwo.category, 'video-switch');
  assert.equal(fourTwo.inputs.filter((p) => p.connectorType === 'HDMI').length, 4);
  assert.equal(fourTwo.outputs.filter((p) => p.connectorType === 'HDMI').length, 2);

  const eightEight = extractDeviceTemplateFromSpecText(
    'AVCo Matrix Switcher\nModel: MX-88\n8 HDMI inputs, 8 HDMI outputs.'
  );
  assert.equal(eightEight.inputs.filter((p) => p.connectorType === 'HDMI').length, 8);
  assert.equal(eightEight.outputs.filter((p) => p.connectorType === 'HDMI').length, 8);
});

test('extractDeviceTemplateFromSpecText keeps pipe rows with firmware and strips sold-separately accessories', () => {
  const template = extractDeviceTemplateFromSpecText(
    'AVCo Network DSP\nModel: ND-2\nNetwork | 1 RJ45 firmware update and control port\nPower consumption: 120 W (PoE injector sold separately)'
  );
  assert.equal(template.category, 'dsp');
  assert.equal(template.powerConsumptionWatts, 120);
  assert.equal(template.inputs.length, 1);
  assert.equal(template.inputs[0].connectorType, 'RJ45');
  assert.equal(template.inputs[0].signalCategory, 'network');
  assert.equal(template.outputs.length, 0);
});

test('extractDeviceTemplateFromSpecText strips brand names from title-only model fallbacks', () => {
  const qsys = extractDeviceTemplateFromSpecText(
    'Q-SYS NV-32-H (Core Capable)\nNetwork video endpoint with 3 HDMI inputs and 2 HDMI outputs.'
  );
  assert.equal(qsys.manufacturer, 'Q-SYS');
  assert.equal(qsys.model, 'NV-32-H');

  const qsc = extractDeviceTemplateFromSpecText(
    'QSC K10.2 Powered Loudspeaker\n2 XLR inputs and 3 XLR outputs.'
  );
  assert.equal(qsc.manufacturer, 'QSC');
  assert.equal(qsc.model, 'K10.2');
  assert.equal(qsc.category, 'speaker');
});

test('extractDeviceTemplateFromSpecText drafts pasted Extron switcher text with DTP ports', () => {
  const text = [
    'Extron IN1608 xi Scaling Presentation Switcher',
    'Model: IN1608 xi',
    'Category: Video',
    'The IN1608 xi is an eight input HDCP-compliant scaling presentation switcher with integrated audio DSP and power amplifier.',
    'Inputs: 4 HDMI, 2 DTP, 2 universal analog video inputs.',
    'Outputs: 2 HDMI, 1 DTP.',
    'Mounting: 1U, half rack width',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text);
  assert.equal(template.manufacturer, 'Extron');
  assert.equal(template.model, 'IN1608 xi');
  assert.equal(template.category, 'video-switch');
  assert.equal(template.rackUnits, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI').length, 4);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDBaseT').length, 2);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDMI').length, 2);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDBaseT').length, 1);
});

test('extractDeviceTemplateFromSpecText drafts Biamp TesiraFORTÉ X 800 DSP with USB audio and five Ethernet ports', () => {
  const text = [
    'TesiraFORTÉ X 800 Meeting Room DSP | Biamp',
    'Product Name: TesiraFORTÉ X 800 Meeting Room DSP',
    'The TesiraFORTÉ X 800 is a powerful, network-ready meeting room DSP with AVB, Dante, AES67, VoIP, and USB audio.',
    'Height | 1.47 inches (37.3 mm)',
    'Power | Power Consumption:',
    '100-240VAC 50/60Hz: < 150W',
    'Audio',
    'Input Type | USB:',
    'Bit Depth: 16-bit / 24-bit',
    'Number of Channels: Up to 2x2',
    'Key features',
    'Power microphones and peripherals with five Gigabit Ethernet ports, four providing PoE+.',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://products.biamp.com/catalog/tesiraforte-x-800',
  });
  assert.equal(template.manufacturer, 'Biamp');
  assert.equal(template.model, 'TesiraFORTÉ X 800');
  assert.equal(template.category, 'dsp');
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'network').length, 5);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'USB-B').length, 1);
});

test('extractDeviceTemplateFromSpecText does not double-count Biamp TesiraFORTÉ AI mic/line inputs', () => {
  const text = [
    'TesiraFORTÉ AI | Biamp',
    'Product Name: TesiraFORTÉ AI',
    'The TesiraFORTÉ AI is a powerful digital signal processor (DSP).',
    'Audio',
    '12 microphone/line inputs and 8 line outputs',
    '12 analog inputs and 8 analog outputs',
    'Connectors',
    'RS-232 serial and GPIO ports',
    'Network Connection | RJ-45 with Ethernet cable',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://products.biamp.com/catalog/tesiraforte-ai',
  });
  assert.equal(template.manufacturer, 'Biamp');
  assert.equal(template.model, 'TesiraFORTÉ AI');
  assert.equal(template.category, 'dsp');
  assert.equal(template.inputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'audio-mic').length, 12);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'audio-line').length, 0);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RS-232').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'control').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'network').length, 1);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'Euroblock' && p.signalCategory === 'audio-line').length, 8);
});

test('extractDeviceTemplateFromSpecText treats Biamp Devio as a conferencing hub and keeps its network RJ45 port', () => {
  const text = [
    'Devio SCR-25C | Biamp',
    'Product Name: Devio SCR-25C Black',
    'The Devio SCR-25C is a conferencing hub bundled with a black Devio DCM-1 pendant microphone for web-based conferencing.',
    'Height | 1.8 inches (46 mm)',
    'Power | 24V DC 60W',
    'Network',
    'Network Connection(s) | RJ-45 with Ethernet cable (Cat 5e and above)',
    'Video',
    'Physical Interfaces | HDMI: HDCP Support: 1.4',
    'Audio',
    'Analog Audio Output (RCA):',
    'Output Impedance (unbalanced): 100Ω',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://products.biamp.com/catalog/devio-scr-25c-black',
  });
  assert.equal(template.manufacturer, 'Biamp');
  assert.equal(template.model, 'SCR-25C');
  assert.equal(template.category, 'conferencing');
  assert.equal(template.powerConsumptionWatts, 60);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'network').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI').length, 1);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'RCA' && p.signalCategory === 'audio-line').length, 1);
});

test('extractDeviceTemplateFromSpecText parses Crestron heading connector rows and ignores LED indicator rows', () => {
  const text = [
    'DM-TX-4K-302-C | Crestron',
    'Model: PW-2407WU (sold separately)',
    'Provides a remote input connection for 4K HDMI and VGA sources as part of a complete DigitalMedia System. Connects to the DM 8G+ input of a DM Switcher or Receiver.',
    'Connectors',
    'VGA IN',
    '(1) HD15, female;',
    'Analog VGA/RGB/video input;',
    'AUDIO IN',
    '(1) 3.5 mm TRS mini phone jack;',
    'Unbalanced stereo line-level audio input;',
    'HDMI IN 1 - 2',
    '(2) 19-pin HDMI Type A, female;',
    'HDMI digital video/audio inputs;',
    '(DVI & Dual-Mode DisplayPort compatible 7 )',
    'DM OUT',
    '(1) 8-pin shielded RJ-45, female;',
    'DM 8G+ output, HDBaseT compliant;',
    '24VDC 0.75A',
    '(1) 2.1 x 5.5 mm DC power connector;',
    '24 VDC power input;',
    'USB HID',
    '(1) USB Type A, female;',
    'USB 2.0 host port for connection of a mouse/keyboard or other USB HID-compliant device',
    'COMPUTER',
    '(1) USB Type B, female;',
    'USB 2.0 device port for computer console (setup)',
    'LAN',
    '(1) 8-pin RJ-45, female;',
    '10Base-T/100Base-TX Ethernet port',
    'HDMI OUT',
    '(1) 19-pin HDMI Type A, female;',
    'HDMI digital video/audio output (DVI compatible 7 )',
    'COM',
    '(1) 5-pin 3.5 mm detachable terminal block;',
    'Bidirectional RS-232 port;',
    'Controls & Indicators',
    'VGA IN',
    '(1) Green LED, indicates video signal presence at the VGA input',
    'HDMI IN 1 - 2',
    '(2) Green LEDs, each indicates HDMI signal presence at the corresponding HDMI input',
    'DM OUT',
    '(2) LEDs, green LED indicates DM link status, amber LED indicates video and HDCP signal presence',
    'HDMI OUT',
    '(1) Green LED, indicates HDMI signal presence at the HDMI output',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.crestron.com/Products/Catalog/Inactive/Discontinued/D/DM-TX-4K-302-C',
  });
  assert.equal(template.manufacturer, 'Crestron');
  assert.equal(template.model, 'DM-TX-4K-302-C');
  assert.equal(template.category, 'video-switch');
  assert.equal(template.inputs.length, 9);
  assert.equal(template.outputs.length, 2);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI').length, 2);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDMI').length, 1);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDBaseT').length, 1);
  assert.ok(template.inputs.some((p) => p.connectorType === 'HD15' && p.signalCategory === 'video'));
  assert.ok(template.inputs.some((p) => p.connectorType === '3.5mm'));
  assert.ok(template.inputs.some((p) => p.connectorType === 'USB-A'));
  assert.ok(template.inputs.some((p) => p.connectorType === 'USB-B'));
  assert.ok(template.inputs.some((p) => p.connectorType === 'RJ45' && p.signalCategory === 'network'));
  assert.ok(template.inputs.some((p) => p.connectorType === 'RS-232'));
  assert.ok(template.inputs.some((p) => p.connectorType === 'DC-Barrel'));
  assert.ok(![...template.inputs, ...template.outputs].some((p) => p.connectorType === 'DisplayPort'));
});

test('extractDeviceTemplateFromSpecText parses Kramer VS-44H2 ports and ignores cable product rows', () => {
  const text = [
    'VS-44H2 4x4 4K HDR HDCP 2.2 Matrix Switcher',
    'High–Performance AV Matrix — Switches 4 4K@60Hz (4:4:4), HDR, HDMI, HDCP (2.2/1.4)–compliant signals to 4 4K@60Hz (4:4:4), HDR, HDMI, HDCP (2.2/1.4)–compliant outputs. Featuring Kramer re–Klocking and Equalization Technology.',
    'Inputs',
    '4 HDMI:',
    'On female HDMI connectors',
    'Outputs',
    '4 HDMI:',
    'On female HDMI connectors',
    'Ports',
    '1 USB:',
    'On a Mini–USB connector for device control',
    '1 RS–232:',
    'On a 3–pin terminal block connector for device control',
    '1 Ethernet:',
    'On an RJ–45 connector',
    '1 USB:',
    'On a USB–type A connector for powering an external device',
    'Video',
    'Max. Resolutions:',
    '4K@60Hz (4:4:4)',
    'DIGITAL',
    'HDMI',
    'Cable',
    'Inputs',
    'Outputs',
    'C-HM/HM/PRO',
    'Premium / High−Speed HDMI Cable with Ethernet',
    'Ethernet - RJ-45',
    'Cable',
    'BC-UNIKAT',
    'CAT6A U/FTP Video & LAN Bulk Cable − Low Smoke & Halogen Free',
    'Ethernet',
    'DGKat',
    'HDBT',
    'Ethernet',
  ].join('\n');
  const template = extractDeviceTemplateFromSpecText(text, {
    url: 'https://www.kramerav.com/product/vs-44h2',
  });
  assert.equal(template.manufacturer, 'Kramer');
  assert.equal(template.model, 'VS-44H2');
  assert.equal(template.category, 'video-switch');
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI').length, 4);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDMI').length, 4);
  assert.equal(template.outputs.length, 4);
  assert.equal(template.inputs.length, 8);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RJ45' && p.signalCategory === 'network').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'USB-A').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'USB-B').length, 1);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'RS-232').length, 1);
});

test('extractDeviceTemplateFromSpecText keeps labeled RJ45 rows and requires physical context for relay and DC ports', () => {
  const network = extractDeviceTemplateFromSpecText(
    'AVCo Network DSP\nModel: ND-2\nNetwork | RJ-45 with Cat5e cable\nPower consumption: 30 W'
  );
  assert.equal(network.category, 'dsp');
  assert.equal(network.inputs.length, 1);
  assert.equal(network.inputs[0].connectorType, 'RJ45');
  assert.equal(network.inputs[0].signalCategory, 'network');

  const prose = extractDeviceTemplateFromSpecText(
    'AVCo Video Switcher\nModel: VS-4\n4 HDMI inputs and 2 HDMI outputs. Relay contact closure for screen control. 12 V DC power input.'
  );
  assert.equal(prose.category, 'video-switch');
  assert.equal(prose.inputs.length, 4);
  assert.equal(prose.outputs.length, 2);
  assert.ok(![...prose.inputs, ...prose.outputs].some((p) => p.connectorType === 'Relay' || p.connectorType === 'DC-Barrel'));

  const physical = extractDeviceTemplateFromSpecText(
    'AVCo Control Processor\nModel: CP-2\n2 relay outputs\n1 12 V DC power jack'
  );
  assert.equal(physical.outputs.filter((p) => p.connectorType === 'Relay' && p.signalCategory === 'control').length, 2);
  assert.equal(physical.inputs.filter((p) => p.connectorType === 'DC-Barrel' && p.signalCategory === 'power').length, 1);
});

test('extractDeviceTemplateFromSpecText reads Connector | Quantity tables from captured pages', () => {
  const template = extractDeviceTemplateFromSpecText(
    [
      'AVCorp DSP-900 Audio Processor | CDW',
      'Model: DSP-900',
      'Professional 1U audio DSP with Dante and USB.',
      'Connector | Quantity',
      'HDMI Input | 10',
      'HDMI Output | 4',
      'RJ45 Dante | 1',
      'Power consumption: 60 W',
    ].join('\n')
  );
  assert.equal(template.manufacturer, 'AVCorp');
  assert.equal(template.model, 'DSP-900');
  assert.equal(template.category, 'dsp');
  assert.equal(template.rackUnits, 1);
  assert.equal(template.powerConsumptionWatts, 60);
  assert.equal(template.inputs.filter((p) => p.connectorType === 'HDMI').length, 10);
  assert.equal(template.outputs.filter((p) => p.connectorType === 'HDMI').length, 4);
  assert.ok(template.inputs.some((p) => p.connectorType === 'RJ45'));
});

