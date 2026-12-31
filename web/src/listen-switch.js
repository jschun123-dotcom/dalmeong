// 듣기 채널 전환(#281, 사람 11/23): '달 라디오'(공용)와 혼자 듣기 'YouTube' 채널은 겹쳐 들리지 않는다.
// - YouTube 플레이어를 열면 달 라디오 소리를 멈춤(켜짐/꺼짐 기억은 바꾸지 않음 — 잠깐 비켜 주는 것)
// - YouTube를 닫으면 열기 전에 라디오가 켜져 있었을 때만 다시 켬(라디오의 평소 페이드 인으로 천천히)
// - 사람이 달 라디오를 켜면 YouTube 플레이어를 닫음(재생도 멈춤)
// - room에 듣는 채널 알림(계약 21절): YouTube를 열면 −1(개인 색 LED), 달 라디오로 돌아오면 그 공용 채널 번호.
// - YouTube를 듣는 중 공용 채널을 고르면 그 순간 YouTube를 닫고 달 라디오 그 채널로 바꿈(사람 11/23 '고르는 순간 멈추고 바꿔').
//   라디오가 꺼져 있었어도 켬(채널을 고른 것 = 달 라디오를 듣겠다는 뜻, 켜짐/꺼짐 기억은 그대로). 재접속 재전송은 room-client가 마지막 채널로.
// 규칙은 여기 한 곳.

/**
 * @param radio { isOn(): boolean, pause(): void, resume(): void }
 * @param youtube { close(): void }
 * @param sendChannel room에 듣는 채널 번호 알림(room.setChannel) — −1 = YouTube, 0~15 = 공용
 * @param publicChannel 지금 고른 공용 채널 번호(처음 값)
 */
export function createListenSwitch({ radio, youtube, sendChannel = () => {}, publicChannel = 0 }) {
  let channel = 'radio'; // 'radio' | 'youtube'
  let resumeRadio = false;
  let publicCh = publicChannel;
  return {
    get channel() { return channel; },
    /** 달 라디오에서 공용 채널을 고름: YouTube 중이면 그 순간 YouTube를 닫고 달 라디오로, 번호 알림 */
    publicChannel(ch) {
      publicCh = ch;
      if (channel === 'youtube') {
        channel = 'radio';
        resumeRadio = false;
        youtube.close(); // onClose → youtubeClosed는 이미 'radio'라 아무것도 안 함
        if (!radio.isOn()) radio.resume();
      }
      sendChannel(ch);
    },
    /** YouTube 플레이어가 열림(영상 고름) */
    youtubeOpened() {
      if (channel === 'youtube') return;
      channel = 'youtube';
      resumeRadio = radio.isOn();
      if (resumeRadio) radio.pause();
      sendChannel(-1);
    },
    /** YouTube 플레이어가 닫힘(패널 닫기) */
    youtubeClosed() {
      if (channel !== 'youtube') return;
      channel = 'radio';
      if (resumeRadio && !radio.isOn()) radio.resume();
      resumeRadio = false;
      sendChannel(publicCh);
    },
    /** 사람이 달 라디오를 켬(버튼·곡 고르기) */
    radioTurnedOn() {
      if (channel !== 'youtube') return;
      channel = 'radio';
      resumeRadio = false;
      youtube.close();
      sendChannel(publicCh);
    },
  };
}

/**
 * 달 라디오·YouTube 화면을 만들고 서로 이어 붙임(main.js와 시험이 같은 연결을 씀).
 * mountRadio(opts)·mountYouTube(opts)는 화면을 만드는 함수(radio-ui.js·my-youtube-ui.js), sendChannel = room.setChannel.
 * 둘은 서로 생기기 전이라 listen을 늦게 이어 붙임. YouTube 자리가 없으면 공용 채널 번호를 바로 보냄
 */
export function connectListening({ mountRadio, mountYouTube, sendChannel }) {
  let listen = null;
  let publicCh = 0;
  const radio = mountRadio({
    onChannel: (ch) => {
      publicCh = ch;
      if (listen) listen.publicChannel(ch);
      else sendChannel(ch);
    },
    onTurnOn: () => listen?.radioTurnedOn(),
  });
  const youtube = mountYouTube({ onOpen: () => listen?.youtubeOpened(), onClose: () => listen?.youtubeClosed() });
  if (youtube) listen = createListenSwitch({ radio, youtube, sendChannel, publicChannel: publicCh });
  return { radio, youtube, listen };
}
