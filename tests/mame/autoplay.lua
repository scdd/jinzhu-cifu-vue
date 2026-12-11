local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/autoplay.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local bet1 = m.ioport.ports[":KEYS1"].fields["Bet 1"]
local start = m.ioport.ports[":KEYS2"].fields["Start (开始)"]
local fr=0
local function rolling()
  local a=xdata:read_u8(0x56); local b=xdata:read_u8(0x57)
  return a==b and (a>>4)==(a&0xF)
end
-- 投币 20 枚（每枚 5 分）
local coinFrames={}
for i=0,19 do coinFrames[300+i*30]=1; coinFrames[306+i*30]=0 end
local tick=0
emu.register_frame_done(function()
  fr=fr+1
  local cf=coinFrames[fr]
  if cf~=nil then coin:set_value(cf) end
  if fr>1000 and fr%90==0 and rolling() then
    bet1:set_value(1); start:set_value(1)
    tick=fr
  end
  if fr==tick+6 then bet1:set_value(0); start:set_value(0) end
  if fr>1000 and fr%10==0 then
    out:write(string.format("%d %d %02X %d %02X %02X %d\n", fr,
      idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      xdata:read_u8(0x56), xdata:read_u8(0x57), idata:read_u8(0x27)))
    if fr%200==0 then out:flush() end
  end
  if fr>14000 then out:close(); m:exit() end
end)
