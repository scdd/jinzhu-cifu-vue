local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/round1.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local coin = m.ioport.ports[":P3"].fields["Coin In (投币)"]
local bet1 = m.ioport.ports[":KEYS1"].fields["Bet 1"]
local start = m.ioport.ports[":KEYS2"].fields["Start (开始)"]
local fr=0
emu.register_frame_done(function()
  fr=fr+1
  if fr==300 then coin:set_value(1) end
  if fr==306 then coin:set_value(0) end
  if fr==400 then bet1:set_value(1) end
  if fr==408 then bet1:set_value(0) end
  if fr==500 then start:set_value(1) end
  if fr==508 then start:set_value(0) end
  if fr>=480 and fr%10==0 then
    out:write(string.format("%d cell=%2d code=%02X gear=%d cr=%02X%02X d=%02X%02X ctr=%02X%02X\n",
      fr, idata:read_u8(0x55), idata:read_u8(0x52), idata:read_u8(0x53),
      xdata:read_u8(0x50), xdata:read_u8(0x51),
      xdata:read_u8(0x56), xdata:read_u8(0x57),
      idata:read_u8(0x04), idata:read_u8(0x05)))
    out:flush()
  end
  if fr>2600 then out:close(); m:exit() end
end)
